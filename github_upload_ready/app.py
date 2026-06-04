import json
import mimetypes
import os
import sys
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse

BASE_DIR = Path(__file__).resolve().parent
MERGE_BUNDLE_DIR = BASE_DIR / "website_merge_bundle"
MERGE_FRONTEND_DIR = MERGE_BUNDLE_DIR / "frontend"

if str(MERGE_BUNDLE_DIR) not in sys.path:
    sys.path.insert(0, str(MERGE_BUNDLE_DIR))

site_review_service = None


def get_site_review_service():
    global site_review_service
    if site_review_service is None:
        from backend.src.candidate_service import CandidateService  # type: ignore

        site_review_service = CandidateService()
    return site_review_service


def _serve_binary_file(handler: BaseHTTPRequestHandler, path: Path) -> None:
    if not path.exists() or not path.is_file():
        handler.send_error(HTTPStatus.NOT_FOUND)
        return
    content_type, _ = mimetypes.guess_type(path.name)
    body = path.read_bytes()
    handler.send_response(HTTPStatus.OK)
    handler.send_header("Content-Type", content_type or "application/octet-stream")
    handler.send_header("Content-Length", str(len(body)))
    handler.end_headers()
    handler.wfile.write(body)


class AppHandler(BaseHTTPRequestHandler):
    def _json_response(self, payload: dict, status: int = HTTPStatus.OK) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:
        parsed = urlparse(self.path)

        if parsed.path in {"/", "/index.html", "/housing.html", "/site-review.html"}:
            _serve_binary_file(self, MERGE_FRONTEND_DIR / "site-review.html")
            return

        if parsed.path.startswith("/css/"):
            _serve_binary_file(self, MERGE_FRONTEND_DIR / parsed.path.lstrip("/"))
            return

        if parsed.path.startswith("/js/"):
            _serve_binary_file(self, MERGE_FRONTEND_DIR / parsed.path.lstrip("/"))
            return

        if parsed.path.startswith("/assets/"):
            _serve_binary_file(self, MERGE_FRONTEND_DIR / parsed.path.lstrip("/"))
            return

        if parsed.path == "/api/site-review/options":
            self._json_response(get_site_review_service().get_options())
            return

        if parsed.path == "/api/site-review/map-overview":
            self._json_response(get_site_review_service().get_overview_map())
            return

        if parsed.path == "/api/site-review/actual-supply":
            self._json_response(get_site_review_service().get_actual_supply_map())
            return

        self.send_error(HTTPStatus.NOT_FOUND)

    def do_POST(self) -> None:
        parsed = urlparse(self.path)

        if parsed.path == "/api/site-review/explore":
            length = int(self.headers.get("Content-Length") or 0)
            raw_body = self.rfile.read(length).decode("utf-8") if length > 0 else "{}"
            try:
                payload_data = json.loads(raw_body or "{}")
            except Exception:
                payload_data = {}

            try:
                from backend.src.candidate_service import SearchFilters as SiteReviewSearchFilters  # type: ignore

                filters_data = payload_data.get("filters") or {}
                filters = SiteReviewSearchFilters(
                    districts=filters_data.get("districts") or [],
                    candidate_scope=filters_data.get("candidate_scope") or "both",
                    station_scope=filters_data.get("station_scope") or "include_conditional",
                    min_area_sqm=filters_data.get("min_area_sqm"),
                    merge_preference=filters_data.get("merge_preference") or "include",
                    policy_need_filter=filters_data.get("policy_need_filter") or "keep",
                    worker_market_filter=filters_data.get("worker_market_filter") or "keep",
                )
                query = str(payload_data.get("query") or "")
                top_k = int(payload_data.get("top_k") or 5)
                self._json_response(get_site_review_service().explore(query, filters, top_k=top_k))
                return
            except Exception as exc:
                self._json_response(
                    {"error": f"site-review explore failed: {exc}"},
                    HTTPStatus.INTERNAL_SERVER_ERROR,
                )
                return

        self.send_error(HTTPStatus.NOT_FOUND)


def main() -> None:
    port = int(os.getenv("PORT", "8000"))
    server = ThreadingHTTPServer(("127.0.0.1", port), AppHandler)
    print(f"Serving site review at http://127.0.0.1:{port}")
    server.serve_forever()


if __name__ == "__main__":
    main()
