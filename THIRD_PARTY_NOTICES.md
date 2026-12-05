# PDF reflow components

SiReader's original code retains its MIT license (see LICENSE). The bundled PDF
reflow implementation also includes the following AGPL components. Distribution
of the combined implementation must comply with those licenses; it is not an
MIT-only bundle.

## Scribe.js layout analysis

- Repository: https://github.com/scribeocr/scribe.js
- Commit: 43c00dc3ccd5612d094317432cdbf94094149ca0
- License: AGPL-3.0-only; full text in src/vendor/scribe-layout/LICENSE.
- Upstream algorithms are unmodified except for a TypeScript checking directive.
- Original files, hashes and provenance are in src/vendor/scribe-layout/UPSTREAM.json.
- The release bundle includes these files under sources/scribe-layout and the
  integration sources under sources/reflow/core and sources/reflow/services.

## MuPDF.js

- Package: mupdf 1.28.1 (Artifex Software)
- Repository: https://github.com/ArtifexSoftware/mupdf
- License: AGPL-3.0-or-later; bundled full text in mupdf/LICENSE.
- The JavaScript and WebAssembly runtime are distributed without modification.
- Source for the packaged version: https://www.npmjs.com/package/mupdf/v/1.28.1
  and https://github.com/ArtifexSoftware/mupdf/tree/1.28.1

SiReader project and build source: https://github.com/mm-o/siyuan-sireader.
Retain the corresponding project sources when distributing modified builds.

## MsEdgeTTS authentication

- Repository: https://github.com/Migushthe2nd/MsEdgeTTS
- File: src/SecMsGec.ts (Git blob 1424d2663018e865e2a009872ec2659aab3fb80e).
- Adapted in src/services/edgeTTSAuth.ts to accept a synchronous SHA-256 callback
  from the existing Electron Node runtime instead of depending on Web Crypto.
- License:

MIT License

Copyright (c) 2023 Migushthe2nd

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
