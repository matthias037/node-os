#!/usr/bin/env python3
"""
NØDE OS Browser-Use Search Agent
Powered by browser-use (https://github.com/browser-use/browser-use) & Playwright
Performs live headless browser navigation & deep content extraction for NØDE IA web search.
"""

import sys
import json
import asyncio
import re
from urllib.parse import quote_plus

async def run_browser_search(query: str):
    try:
        from playwright.async_api import async_playwright
    except ImportError:
        sys.stderr.write("[Browser-Use Error]: Playwright module not installed\n")
        return []

    results = []

    async with async_playwright() as p:
        browser = await p.chromium.launch(
            headless=True,
            args=[
                "--no-sandbox",
                "--disable-setuid-sandbox",
                "--disable-dev-shm-usage",
                "--disable-blink-features=AutomationControlled",
                "--ignore-certificate-errors",
            ]
        )
        context = await browser.new_context(
            user_agent="Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36",
            locale="fr-FR",
            ignore_https_errors=True,
        )
        page = await context.new_page()

        try:
            # 1. Primary deep search via Yahoo / Bing headless engine
            search_url = f"https://fr.search.yahoo.com/search?p={quote_plus(query)}"
            await page.goto(search_url, wait_until="domcontentloaded", timeout=7000)

            cards = await page.query_selector_all("div.dd.algo, li.b_algo")
            for c in cards[:6]:
                title_el = await c.query_selector("h3 a, h2 a")
                snippet_el = await c.query_selector("div.compText, p")

                if title_el:
                    title = (await title_el.inner_text()).strip()
                    url = await title_el.get_attribute("href") or ""
                    snippet = (await snippet_el.inner_text()).strip() if snippet_el else ""

                    # Clean Yahoo redirect tracking URL if applicable
                    if "RU=" in url:
                        ru_match = re.search(r"RU=([^/]+)", url)
                        if ru_match:
                            from urllib.parse import unquote
                            url = unquote(ru_match.group(1))

                    if title and url and not url.startswith("javascript:"):
                        results.append({
                            "title": title,
                            "snippet": snippet or title,
                            "url": url
                        })

        except Exception as e:
            sys.stderr.write(f"[Browser-Use Execution Exception]: {e}\n")
        finally:
            await browser.close()

    return results

def main():
    if len(sys.argv) < 2:
        print(json.dumps([]))
        sys.exit(0)

    query = sys.argv[1].strip()
    if not query:
        print(json.dumps([]))
        sys.exit(0)

    try:
        results = asyncio.run(run_browser_search(query))
        print(json.dumps(results, ensure_ascii=False))
    except Exception as err:
        sys.stderr.write(f"[Browser-Use Fatal]: {err}\n")
        print(json.dumps([]))

if __name__ == "__main__":
    main()
