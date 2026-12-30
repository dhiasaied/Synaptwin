import sqlite3

import pytest
from conftest import ACCOUNT, until
from starlette.websockets import WebSocketDisconnect

WS = "/ws/session"


def test_account_round_trip(client):
    assert client.get("/api/me").status_code == 401
    created = client.post("/api/auth/signup", json=ACCOUNT)
    assert created.status_code == 201 and "password" not in created.text
    assert client.get("/api/me").json() == {"name": "Test Learner", "email": ACCOUNT["email"], "results": {}}
    assert client.post("/api/auth/signout").status_code == 204
    assert client.get("/api/me").status_code == 401
    login = {k: ACCOUNT[k] for k in ("email", "password")}
    assert client.post("/api/auth/signin", json=login | {"email": "LEARNER@example.test"}).status_code == 200


def test_cookie_flags(make_client):
    cookie = make_client(cookie_secure=True).post("/api/auth/signup", json=ACCOUNT).headers["set-cookie"]
    assert "HttpOnly" in cookie and "SameSite=strict" in cookie and "Secure" in cookie


def test_signed_out_cookie_is_dead(learner):
    token = learner.cookies["synaptwin_login"]
    learner.post("/api/auth/signout")
    assert learner.get("/api/me", headers={"cookie": f"synaptwin_login={token}"}).status_code == 401


def test_database_stores_no_password_and_no_token(learner, tmp_path):
    token = learner.cookies["synaptwin_login"]
    rows = str(sqlite3.connect(tmp_path / "0.db").execute("SELECT u.password, l.digest FROM users u, logins l").fetchall())
    assert "argon2id" in rows and ACCOUNT["password"] not in rows and token not in rows


@pytest.mark.parametrize("change", [{"password": "short"}, {"email": "nope"}, {"name": "  "}, {"admin": True}])
def test_bad_sign_up_is_refused(client, change):
    assert client.post("/api/auth/signup", json=ACCOUNT | change).status_code == 422


def test_duplicate_email(learner):
    assert learner.post("/api/auth/signup", json=ACCOUNT).status_code == 409


def test_guessing_passwords_is_throttled(learner):
    wrong = {"email": ACCOUNT["email"], "password": "wrong-password"}
    codes = [learner.post("/api/auth/signin", json=wrong).status_code for _ in range(10)]
    assert codes == [401] * 8 + [429] * 2


def test_other_sites_cannot_post(client):
    assert client.post("/api/auth/signup", json=ACCOUNT, headers={"origin": "https://evil.test"}).status_code == 403


def test_other_sites_cannot_open_a_socket(learner):
    with pytest.raises(WebSocketDisconnect), learner.websocket_connect(WS, headers={"origin": "https://evil.test"}):
        pass


def test_socket_needs_a_login(client):
    with client.websocket_connect(WS) as socket, pytest.raises(WebSocketDisconnect) as closed:
        socket.receive_json()
    assert closed.value.code == 4401


def test_drive_over_the_socket(learner):
    with learner.websocket_connect(WS) as socket:
        hello = socket.receive_json()
        assert hello["type"] == "hello" and hello["label"].startswith("Simulated data")
        start = until(socket, lambda f: f["type"] == "state")["pose"]["x"]
        socket.send_json({"type": "start", "seq": 1})
        assert until(socket, lambda f: f["type"] == "ack")["status"] == "accepted"
        until(socket, lambda f: f.get("powered"))
        for seq in range(2, 8):
            socket.send_json({"type": "drive", "seq": seq, "linear": 5, "angular": 0})
            assert until(socket, lambda f: f["type"] == "ack")["status"] == "clamped"
            until(socket, lambda f: f["type"] == "state")
        assert until(socket, lambda f: f["type"] == "state")["pose"]["x"] > start


def test_each_learner_has_a_private_robot(learner):
    other = {**ACCOUNT, "email": "second@example.test"}
    with learner.websocket_connect(WS) as mine:
        first = mine.receive_json()["session"]
        mine.send_json({"type": "start", "seq": 1})
        until(mine, lambda f: f.get("powered"))
        learner.cookies.clear()
        learner.post("/api/auth/signup", json=other)
        with learner.websocket_connect(WS) as theirs:
            assert theirs.receive_json()["session"] != first
            assert until(theirs, lambda f: f["type"] == "state")["powered"] is False


def test_reconnecting_finds_the_same_robot_with_motors_off(learner):
    with learner.websocket_connect(WS) as socket:
        first = socket.receive_json()["session"]
        socket.send_json({"type": "start", "seq": 1})
        until(socket, lambda f: f.get("powered"))
    with learner.websocket_connect(WS) as socket:
        assert socket.receive_json()["session"] == first
        assert until(socket, lambda f: f["type"] == "state")["powered"] is False


def test_a_second_window_replaces_the_first(learner):
    with learner.websocket_connect(WS) as old:
        old.receive_json()
        with learner.websocket_connect(WS) as new, pytest.raises(WebSocketDisconnect) as closed:
            new.receive_json()
            while True:
                old.receive_json()
        assert closed.value.code == 4409


@pytest.mark.parametrize("limit,reason", [({"idle_minutes": 0.005}, "idle"), ({"session_minutes": 0.005}, "time limit")])
def test_sessions_time_out(make_client, tmp_path, limit, reason):
    client = make_client(**limit)
    client.post("/api/auth/signup", json=ACCOUNT)
    with client.websocket_connect(WS) as socket, pytest.raises(WebSocketDisconnect) as closed:
        while True:
            socket.receive_json()
    assert (closed.value.code, closed.value.reason) == (4410, reason)
    assert sqlite3.connect(tmp_path / "0.db").execute("SELECT reason FROM journal").fetchall() == [(reason,)]


def test_capacity_is_limited(make_client):
    client = make_client(max_sessions=1)
    client.post("/api/auth/signup", json=ACCOUNT)
    with client.websocket_connect(WS) as socket:
        socket.receive_json()
        client.cookies.clear()
        client.post("/api/auth/signup", json={**ACCOUNT, "email": "second@example.test"})
        with client.websocket_connect(WS) as second, pytest.raises(WebSocketDisconnect) as closed:
            second.receive_json()
        assert closed.value.code == 4503


def test_flooding_closes_the_connection(make_client):
    client = make_client(commands_per_second=5)
    client.post("/api/auth/signup", json=ACCOUNT)
    with client.websocket_connect(WS) as socket, pytest.raises(WebSocketDisconnect) as closed:
        for seq in range(260):
            socket.send_json({"type": "stop", "seq": seq})
        while True:
            socket.receive_json()
    assert closed.value.code == 4429


def test_exercise_result_is_saved(learner):
    with learner.websocket_connect(WS) as socket:
        until(socket, lambda f: f["type"] == "state")
        socket.send_json({"type": "exercise_start", "seq": 1, "exercise": "first-impulse"})
        socket.send_json({"type": "start", "seq": 2})
        until(socket, lambda f: (f.get("exercise") or {}).get("step") == 1)
        seq = 3
        while True:
            socket.send_json({"type": "drive", "seq": seq, "linear": 0.6, "angular": 0})
            seq += 1
            if until(socket, lambda f: f["type"] == "state")["exercise"]["step"] == 2:
                break
        socket.send_json({"type": "stop", "seq": seq})
        until(socket, lambda f: f.get("event") == "complete")
    result = learner.get("/api/me").json()["results"]["first-impulse"]
    assert result["completions"] == 1 and result["fewest_contacts"] == 0


def test_sign_out_ends_the_simulation(learner):
    with learner.websocket_connect(WS) as socket:
        socket.receive_json()
        learner.post("/api/auth/signout")
        with pytest.raises(WebSocketDisconnect) as closed:
            while True:
                socket.receive_json()
        assert closed.value.code == 4410


def test_health_and_course(client):
    assert client.get("/api/health").json()["status"] == "ok"
    assert len(client.get("/api/exercises").json()) == 8
    assert client.get("/openapi.json").status_code == 404
