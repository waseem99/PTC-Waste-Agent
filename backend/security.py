"""Small ASGI middleware, no private framework request attributes."""
from starlette.datastructures import Headers,MutableHeaders
from starlette.responses import JSONResponse

class SecurityMiddleware:
    def __init__(self,app):
        self.app=app

    async def __call__(self,scope,receive,send):
        if scope["type"]!="http":
            return await self.app(scope,receive,send)
        api=scope["path"].startswith("/api/")
        async def secure_send(message):
            if message["type"]=="http.response.start":
                headers=MutableHeaders(scope=message)
                headers["X-Content-Type-Options"]="nosniff"
                headers["Referrer-Policy"]="no-referrer"
                headers["X-Frame-Options"]="DENY"
                if api:
                    headers["Cache-Control"]="no-store"
            await send(message)

        if api and scope["method"] in {"POST","PUT","PATCH"}:
            length=Headers(scope=scope).get("content-length")
            if length is not None and (not length.isdecimal() or len(length)>10 or int(length)>65536):
                return await JSONResponse({"detail":{"code":"request_too_large"}},status_code=413)(scope,receive,secure_send)
            body=bytearray()
            while True:
                message=await receive()
                if message["type"]=="http.disconnect":
                    return
                chunk=message.get("body",b"")
                if len(body)+len(chunk)>65536:
                    return await JSONResponse({"detail":{"code":"request_too_large"}},status_code=413)(scope,receive,secure_send)
                body.extend(chunk)
                if not message.get("more_body",False):
                    break
            delivered=False
            async def bounded_receive():
                nonlocal delivered
                if not delivered:
                    delivered=True
                    return {"type":"http.request","body":bytes(body),"more_body":False}
                return await receive()
            return await self.app(scope,bounded_receive,secure_send)
        return await self.app(scope,receive,secure_send)
