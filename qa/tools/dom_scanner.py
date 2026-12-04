"""DOM, accessibility (axe-core), layout, and custom-UI-rule scanner for ArchivePeak QA."""

from __future__ import annotations

from typing import Any, Dict, List

from axe_playwright_python.sync_playwright import Axe


FORBIDDEN_NATIVE_TAGS = (
    "button",
    "input",
    "select",
    "textarea",
    "option",
    "dialog",
    "details",
    "progress",
    "meter",
    "datalist",
)


def scan_dom(page, view_name: str, run_axe: bool = True) -> Dict[str, Any]:
    """Scans the active page DOM for native tag violations, duplicate IDs, missing labels,
    small click targets (< 28px), horizontal overflow, and axe-core serious/critical issues."""
    dom_report = page.evaluate(
        """(forbiddenTags) => {
          const forbiddenCounts = {};
          for (const tag of forbiddenTags) {
            const count = document.querySelectorAll(tag).length;
            if (count > 0) forbiddenCounts[tag] = count;
          }

          const ids = new Map();
          const duplicateIds = [];
          document.querySelectorAll('[id]').forEach((el) => {
            const id = el.id;
            if (!id) return;
            const prev = ids.get(id) || 0;
            ids.set(id, prev + 1);
            if (prev === 1) duplicateIds.push(id);
          });

          const missingAlt = [];
          document.querySelectorAll('img').forEach((img) => {
            const alt = img.getAttribute('alt');
            const ariaHidden = img.getAttribute('aria-hidden');
            if (ariaHidden !== 'true' && (alt === null || alt.trim() === '')) {
              missingAlt.push(img.outerHTML.slice(0, 100));
            }
          });

          const unlabeledInteractive = [];
          const smallTargets = [];
          const interactiveSelectors = '[role="button"], [role="tab"], [role="checkbox"], [role="switch"], [role="menuitem"], [role="option"], [role="slider"]';
          document.querySelectorAll(interactiveSelectors).forEach((el) => {
            const style = getComputedStyle(el);
            if (style.display === 'none' || style.visibility === 'hidden') return;
            const rect = el.getBoundingClientRect();
            if (rect.width === 0 || rect.height === 0) return;

            const ariaLabel = el.getAttribute('aria-label') || '';
            const ariaLabelledBy = el.getAttribute('aria-labelledby') || '';
            const text = (el.innerText || '').trim();
            if (!ariaLabel.trim() && !ariaLabelledBy.trim() && !text) {
              unlabeledInteractive.push({
                role: el.getAttribute('role'),
                testId: el.getAttribute('data-testid'),
                html: el.outerHTML.slice(0, 120),
              });
            }

            if (rect.width < 28 || rect.height < 28) {
              smallTargets.push({
                role: el.getAttribute('role'),
                testId: el.getAttribute('data-testid'),
                text: text.slice(0, 40),
                w: Math.round(rect.width),
                h: Math.round(rect.height),
              });
            }
          });

          const docOverflowX = document.documentElement.scrollWidth > window.innerWidth + 1;
          return {
            forbiddenCounts,
            duplicateIds,
            missingAlt,
            unlabeledInteractive,
            smallTargets,
            docOverflowX,
            scrollWidth: document.documentElement.scrollWidth,
            innerWidth: window.innerWidth,
          };
        }""",
        list(FORBIDDEN_NATIVE_TAGS),
    )

    axe_serious_critical: List[Dict[str, Any]] = []
    axe_all_count = 0
    if run_axe:
        axe = Axe()
        results = axe.run(page)
        violations = results.response.get("violations", [])
        axe_all_count = len(violations)
        for v in violations:
            if v.get("impact") in ("serious", "critical"):
                axe_serious_critical.append(
                    {
                        "id": v.get("id"),
                        "impact": v.get("impact"),
                        "description": v.get("description"),
                        "nodes": len(v.get("nodes", [])),
                        "sample": [n.get("html", "")[:120] for n in v.get("nodes", [])[:2]],
                    }
                )

    return {
        "view": view_name,
        **dom_report,
        "axeTotalViolations": axe_all_count,
        "axeSeriousCritical": axe_serious_critical,
    }
