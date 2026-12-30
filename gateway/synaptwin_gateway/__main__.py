"""Start the gateway: python -m synaptwin_gateway"""

import uvicorn

from .settings import Settings


def main() -> None:
    settings = Settings()
    uvicorn.run(
        "synaptwin_gateway.app:create_app",
        factory=True,
        host=settings.host,
        port=settings.port,
        # One frame may never be larger than a command can legitimately be.
        ws_max_size=settings.max_message_bytes,
        # Only trust X-Forwarded-For from the reverse proxies listed here.
        proxy_headers=bool(settings.trusted_proxies),
        forwarded_allow_ips=settings.trusted_proxies or None,
        server_header=False,
    )


if __name__ == "__main__":
    main()
