# Third-Party Notices

SiReader's original code is licensed under the MIT License (see `LICENSE`).

## Embedded Libraries

- **EmbedPDF (`@embedpdf/viewer`, `@embedpdf/engine`)**: Used for PDF rendering, native annotations, and direct per-page text/geometry extraction.
- **foliate-js**: Used for EPUB/MOBI/AZW3 parsing and rendering (with local patch in `patches/foliate-js@0.0.0.patch`).
- **sherpa-onnx**: Optional offline TTS runtime (downloaded on demand to `public/siyuan-sireader/runtime/sherpa-onnx/`).
- **MsEdgeTTS (`SecMsGec.ts`)**: `Sec-MS-GEC v2` token hashing in `src/tts/TTSEngine.ts` adapted from [Migushthe2nd/MsEdgeTTS](https://github.com/Migushthe2nd/MsEdgeTTS) (MIT License, Copyright (c) 2023 Migushthe2nd).

## Removed Legacy Components

- `Scribe.js` (`src/vendor/scribe-layout`) and `MuPDF.js` (`mupdf`) were completely removed as part of the migration to the EmbedPDF-native Structured Document Text (SDT) reflow pipeline.
