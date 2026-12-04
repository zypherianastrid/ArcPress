"""Console, pageerror, unhandledrejection, and CSP/capability collector for ArchivePeak QA."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import List


FORBIDDEN_PATTERNS = (
    "content security policy",
    "not allowed",
    "permission denied",
    "unhandledrejection",
    "uncaught (in promise)",
    "__tauri_internals__ is not defined",
)


@dataclass
class ConsoleCollector:
    console_errors: List[str] = field(default_factory=list)
    page_errors: List[str] = field(default_factory=list)
    security_warnings: List[str] = field(default_factory=list)
    all_messages: List[str] = field(default_factory=list)

    def attach(self, page) -> None:
        page.on("console", self._on_console)
        page.on("pageerror", self._on_page_error)

    def _on_console(self, msg) -> None:
        text = f"[{msg.type}] {msg.text}"
        self.all_messages.append(text)
        lower = msg.text.lower()
        if msg.type == "error":
            self.console_errors.append(text)
        if any(pat in lower for pat in FORBIDDEN_PATTERNS):
            self.security_warnings.append(text)

    def _on_page_error(self, err) -> None:
        text = f"[pageerror] {err}"
        self.page_errors.append(text)
        self.all_messages.append(text)

    def has_failures(self) -> bool:
        return bool(self.console_errors or self.page_errors or self.security_warnings)

    def summary(self) -> dict:
        return {
            "console_errors": list(self.console_errors),
            "page_errors": list(self.page_errors),
            "security_warnings": list(self.security_warnings),
            "total_messages": len(self.all_messages),
        }
