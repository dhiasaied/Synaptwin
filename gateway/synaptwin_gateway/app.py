"""HTTP and WebSocket interface."""

from __future__ import annotations

import re
from contextlib import asynccontextmanager
from typing import Annotated

from fastapi import Depends, FastAPI, HTTPException, Request, Response, WebSocket, WebSocketDisconnect
from fastapi.responses import JSONResponse
from pydantic import AfterValidator, BaseModel, ConfigDict, Field, StringConstraints
from starlette.requests import HTTPConnection

from . import __version__
from .database import Database
from .exercises import EXERCISES
from .security import Throttle, hash_password, new_token, token_digest, verify_password
from .sessions import CloseCode, Full, SessionManager, close_socket
from .settings import Settings

COOKIE = "synaptwin_login"


def _email(value: str) -> str:
    value = value.strip().lower()
    if not re.fullmatch(r"[^@\s]{1,64}@[^@\s.]+(\.[^@\s.]+)+", value):
        raise ValueError("Enter a valid email address")
    return value


Email = Annotated[str, Field(max_length=200), AfterValidator(_email)]


class SignIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    email: Email
    password: str = Field(min_length=1, max_length=128)


class SignUp(SignIn):
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=60)]
    password: str = Field(min_length=10, max_length=128)


def user_from(connection: HTTPConnection) -> dict | None:
    token = connection.cookies.get(COOKIE)
    return connection.app.state.database.user_by_login(token_digest(token)) if token else None


def current_user(request: Request) -> dict:
    if user := user_from(request):
        return user
    raise HTTPException(401, "Sign in first.")


User = Annotated[dict, Depends(current_user)]


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or Settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        app.state.database = Database(settings.database)
        app.state.sessions = SessionManager(settings, app.state.database)
        yield
        await app.state.sessions.shutdown()
        app.state.database.close()

    app = FastAPI(title="Synaptwin gateway", version=__version__, lifespan=lifespan, docs_url=None, redoc_url=None, openapi_url=None)
    failures = Throttle(limit=8, window=300)
    signups = Throttle(limit=20, window=3600)

    @app.middleware("http")
    async def protect(request: Request, call_next):
        # Requests that change something must come from our own pages.
        if request.method not in ("GET", "HEAD") and request.headers.get("origin", "").rstrip("/") not in settings.origins:
            return JSONResponse({"detail": "Origin not allowed."}, 403)
        response = await call_next(request)
        response.headers.update({"X-Content-Type-Options": "nosniff", "Cache-Control": "no-store", "Referrer-Policy": "same-origin"})
        return response

    # ------------------------------------------------------------ helpers
    def log_in(response: Response, user: dict) -> dict:
        token = new_token()
        seconds = settings.login_hours * 3600
        app.state.database.add_login(token_digest(token), user["id"], seconds)
        # HttpOnly keeps the token away from scripts; Strict keeps it off other sites' requests.
        response.set_cookie(COOKIE, token, max_age=seconds, httponly=True, secure=settings.cookie_secure, samesite="strict", path="/")
        return {"name": user["name"], "email": user["email"]}

    def address(request: Request) -> str:
        return request.client.host if request.client else "unknown"

    # ------------------------------------------------------------ accounts
    @app.post("/api/auth/signup", status_code=201)
    def sign_up(body: SignUp, request: Request, response: Response) -> dict:
        if signups.blocked(address(request)):
            raise HTTPException(429, "Too many new accounts from this address. Try again later.")
        signups.record(address(request))
        user = app.state.database.add_user(body.email, body.name, hash_password(body.password))
        if not user:
            raise HTTPException(409, "This email already has an account. Sign in instead.")
        return log_in(response, user)

    @app.post("/api/auth/signin")
    def sign_in(body: SignIn, request: Request, response: Response) -> dict:
        keys = (f"ip:{address(request)}", f"email:{body.email}")
        if any(failures.blocked(k) for k in keys):
            raise HTTPException(429, "Too many attempts. Wait five minutes.")
        user = app.state.database.user_by_email(body.email)
        if not verify_password(user["password"] if user else None, body.password):
            for key in keys:
                failures.record(key)
            raise HTTPException(401, "Email or password is not correct.")
        failures.clear(keys[1])
        return log_in(response, user)

    @app.post("/api/auth/signout", status_code=204)
    async def sign_out(request: Request, response: Response) -> None:
        if user := user_from(request):
            app.state.database.drop_login(token_digest(request.cookies[COOKIE]))
            await app.state.sessions.end_for(user["id"], "signed out")
        response.delete_cookie(COOKIE, path="/")

    @app.get("/api/me")
    def me(user: User) -> dict:
        return {"name": user["name"], "email": user["email"], "results": app.state.database.results(user["id"])}

    # ------------------------------------------------------------ course
    @app.get("/api/exercises")
    def exercises() -> list[dict]:
        return [e.public() for e in EXERCISES]

    @app.get("/api/health")
    def health() -> dict:
        return {"status": "ok", "version": __version__, "backend": settings.backend}

    @app.delete("/api/session", status_code=204)
    async def end_session(user: User) -> None:
        await app.state.sessions.end_for(user["id"], "ended by learner")

    # ------------------------------------------------------------ robot
    @app.websocket("/ws/session")
    async def robot(socket: WebSocket) -> None:
        # Refused before the handshake: other sites never get a connection at all.
        if socket.headers.get("origin", "").rstrip("/") not in settings.origins:
            await socket.close(1008)
            return
        user = user_from(socket)
        await socket.accept()
        if not user:
            await close_socket(socket, CloseCode.LOGIN_REQUIRED, "Sign in first.")
            return
        try:
            session = await app.state.sessions.obtain(user)
        except Full:
            await close_socket(socket, CloseCode.FULL, "All simulation places are in use.")
            return
        await session.attach(socket)
        try:
            while True:
                message = await socket.receive()
                if message["type"] == "websocket.disconnect":
                    break
                if session.socket is not socket:
                    break  # replaced by a newer window
                if message.get("text") is None:
                    await close_socket(socket, 1003, "Text only.")
                    break
                await session.receive(message["text"])
        except (WebSocketDisconnect, RuntimeError):
            pass
        finally:
            session.detach(socket)

    return app
