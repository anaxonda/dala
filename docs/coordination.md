## 2026-12-20 · Phase 1 plan

Start with the unchanged pytest suite. Record offline HTML and API inputs for seven driver families and compare normalized EPUB contents before and after refactoring. Move network operations behind an injectable server transport, expose an in-memory conversion boundary, and separate optional server dependencies. Verify CLI and server compatibility and review the diff before pushing browser-engine.

The gpt-6.2-sol team uses medium reasoning. Fixtures owns recordings and replay tests, transport owns network calls, core owns byte output and dependency boundaries. I own driver requirements, integration, tests and branch operations. Next assignments cover TS extraction and comparison, EPUB and reading, extension builds, and site capture. Record each milestone here. Deployment waits for passing tests.
