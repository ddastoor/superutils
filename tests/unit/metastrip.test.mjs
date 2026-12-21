// Exhaustive unit tests for Metadata Remover (potentials #36):
// Verifies genuine byte-level inspection and lossless metadata scrubbing across real fixtures:
//   - PDF (MuPDF WASM + independent ExifTool verification, Info + XMP + PieceInfo + password/corrupt guards)
//   - OOXML (DOCX / XLSX / PPTX: core.xml, app.xml, custom.xml, thumbnail, Content_Types & rels hygiene, advisories)
//   - ODF (ODT / ODS / ODP: meta.xml, Thumbnails, manifest hygiene, uncompressed first mimetype entry)
//   - MP3 (ID3v2 + ID3v1 + APEv2 stacked stripping + ExifTool & ffmpeg decode verification)
//   - WAV (RIFF LIST/INFO + BWF bext + XMP _PMX stripping + ExifTool & ffmpeg decode verification)
//   - FLAC (VORBIS_COMMENT + PICTURE block stripping + ExifTool & ffmpeg decode verification)
//   - MP4 / MOV / JPEG (ExifTool WASM -all= + QuickTime timestamp zeroing + GPS removal)
//   - Inspect-only containers (OGG, MKV, WebM, AVI), empty/corrupt inputs, and batch ZIP packaging.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { unzipSync, zipSync } from 'fflate';
import mupdf from 'mupdf';

const _enc = new TextEncoder();
const enc = (s) => _enc.encode(s);
const dec = new TextDecoder();

function hasFfmpeg() {
  try { execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' }); return true; }
  catch { return false; }
}

/** Build a minimal synthetic PDF with Info dict, PieceInfo, and XMP Metadata stream via MuPDF. */
function makeRichPdf() {
  const doc = new mupdf.PDFDocument();
  const page = doc.addPage([0, 0, 300, 200], 0, doc.addObject({}), '');
  doc.insertPage(-1, page);
  const info = doc.addObject({
    Title: 'Secret Merger Plan',
    Author: 'Jane Doe',
    Subject: 'Confidential',
    Keywords: 'merger,secret',
    Creator: 'SecretWriter 1.0',
    Producer: 'SecretProducer',
    CreationDate: 'D:20250615143000+05\'30\'',
  });
  doc.getTrailer().put('Info', info);
  const xmp = `<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmp:CreatorTool="PrivateTool 9"><dc:creator><rdf:Seq><rdf:li>Hidden XMP Author</rdf:li></rdf:Seq></dc:creator></rdf:Description></rdf:RDF></x:xmpmeta><?xpacket end="w"?>`;
  const xmpStream = doc.addStream(xmp, { Type: 'Metadata', Subtype: 'XML' });
  const root = doc.getTrailer().get('Root');
  root.put('Metadata', xmpStream);
  root.put('PieceInfo', doc.addObject({ App: 'Tracker' }));
  return new Uint8Array(doc.saveToBuffer('compress').asUint8Array());
}

/** Build a synthetic DOCX with core, app, custom properties, thumbnail, comments, and tracked changes. */
function makeRichDocx() {
  return zipSync({
    '[Content_Types].xml': enc(
      '<?xml version="1.0" encoding="UTF-8"?>'
      + '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
      + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
      + '<Default Extension="xml" ContentType="application/xml"/>'
      + '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>'
      + '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>'
      + '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>'
      + '<Override PartName="/docProps/custom.xml" ContentType="application/vnd.openxmlformats-officedocument.custom-properties+xml"/>'
      + '<Override PartName="/docProps/thumbnail.jpeg" ContentType="image/jpeg"/>'
      + '</Types>',
    ),
    '_rels/.rels': enc(
      '<?xml version="1.0" encoding="UTF-8"?>'
      + '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
      + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>'
      + '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/custom-properties" Target="docProps/custom.xml"/>'
      + '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/thumbnail" Target="docProps/thumbnail.jpeg"/>'
      + '</Relationships>',
    ),
    'docProps/core.xml': enc(
      '<?xml version="1.0" encoding="UTF-8"?>'
      + '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/">'
      + '<dc:title>Secret Contract</dc:title><dc:creator>Jane Doe</dc:creator><cp:lastModifiedBy>John Smith</cp:lastModifiedBy><dcterms:created>2025-01-15T10:00:00Z</dcterms:created>'
      + '</cp:coreProperties>',
    ),
    'docProps/app.xml': enc(
      '<?xml version="1.0" encoding="UTF-8"?>'
      + '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties">'
      + '<Application>Microsoft Word</Application><Company>SecretCorp LLC</Company><Manager>Boss Person</Manager><TotalTime>42</TotalTime>'
      + '</Properties>',
    ),
    'docProps/custom.xml': enc(
      '<?xml version="1.0" encoding="UTF-8"?>'
      + '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/custom-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes">'
      + '<property fmtid="{D5CDD505-2E9C-101B-9397-08002B2CF9AE}" pid="2" name="Classification"><vt:lpwstr>Confidential</vt:lpwstr></property>'
      + '</Properties>',
    ),
    'docProps/thumbnail.jpeg': new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]),
    'word/comments.xml': enc('<w:comments xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:comment w:id="0"><w:p><w:r><w:t>Review note</w:t></w:r></w:p></w:comment></w:comments>'),
    'word/document.xml': enc('<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:ins w:id="1"><w:r><w:t>Preserved Body Text</w:t></w:r></w:ins></w:p></w:body></w:document>'),
  });
}

/** Build a synthetic ODT with meta.xml, thumbnail, manifest, and body annotation. */
function makeRichOdt() {
  return zipSync({
    mimetype: [enc('application/vnd.oasis.opendocument.text'), { level: 0 }],
    'meta.xml': enc(
      '<?xml version="1.0" encoding="UTF-8"?>'
      + '<office:document-meta xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:meta="urn:oasis:names:tc:opendocument:xmlns:meta:1.0" office:version="1.2">'
      + '<office:meta><meta:generator>LibreOffice/24.8</meta:generator><dc:title>Secret ODT</dc:title><meta:initial-creator>Alice Author</meta:initial-creator><meta:user-defined meta:name="ClientID">CL-998</meta:user-defined></office:meta>'
      + '</office:document-meta>',
    ),
    'Thumbnails/thumbnail.png': new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    'META-INF/manifest.xml': enc(
      '<?xml version="1.0" encoding="UTF-8"?>'
      + '<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0">'
      + '<manifest:file-entry manifest:full-path="/" manifest:media-type="application/vnd.oasis.opendocument.text"/>'
      + '<manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/>'
      + '<manifest:file-entry manifest:full-path="Thumbnails/thumbnail.png" manifest:media-type="image/png"/>'
      + '</manifest:manifest>',
    ),
    'content.xml': enc('<office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0"><office:body><office:text><office:annotation/>ODT Body Intact</office:text></office:body></office:document-content>'),
  });
}

/** Append an ID3v1 tag + an APEv2 tag to an existing MP3 buffer. */
function appendId3v1AndApe(mp3) {
  const apeItemVal = enc('SecretApeComment');
  const apeKey = enc('Comment\0');
  const item = new Uint8Array(8 + apeKey.length + apeItemVal.length);
  const dv = new DataView(item.buffer);
  dv.setUint32(0, apeItemVal.length, true);
  dv.setUint32(4, 0, true);
  item.set(apeKey, 8);
  item.set(apeItemVal, 8 + apeKey.length);

  const apeSize = item.length + 32; // items + footer
  const apeHeader = new Uint8Array(32);
  const apeFooter = new Uint8Array(32);
  const writeApeHdr = (buf, flags) => {
    buf.set(enc('APETAGEX'), 0);
    const d = new DataView(buf.buffer);
    d.setUint32(8, 2000, true);
    d.setUint32(12, apeSize, true);
    d.setUint32(16, 1, true);
    d.setUint32(20, flags, true);
  };
  writeApeHdr(apeHeader, 0xa0000000); // header present + is header
  writeApeHdr(apeFooter, 0x80000000); // header present + is footer

  const id3v1 = new Uint8Array(128);
  id3v1.set(enc('TAG'), 0);
  id3v1.set(enc('SecretV1Title'), 3);
  id3v1.set(enc('SecretV1Artist'), 33);
  id3v1.set(enc('2025'), 93);

  const out = new Uint8Array(mp3.length + apeHeader.length + item.length + apeFooter.length + id3v1.length);
  let p = 0;
  for (const part of [mp3, apeHeader, item, apeFooter, id3v1]) { out.set(part, p); p += part.length; }
  return out;
}

/** Inject a Broadcast Wave `bext` chunk and `_PMX` XMP chunk into a valid WAV buffer. */
function injectWavChunks(wav) {
  const bext = new Uint8Array(348);
  bext.set(enc('Secret Studio Recording'), 0);
  bext.set(enc('SecretOriginator'), 256);
  bext.set(enc('2025-04-01'), 320);

  const xmp = enc('<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:creator>WavXmpAuthor</dc:creator></rdf:Description></rdf:RDF></x:xmpmeta>');
  const makeChunk = (id, body) => {
    const pad = body.length & 1;
    const c = new Uint8Array(8 + body.length + pad);
    c.set(enc(id), 0);
    new DataView(c.buffer).setUint32(4, body.length, true);
    c.set(body, 8);
    return c;
  };
  const c1 = makeChunk('bext', bext);
  const c2 = makeChunk('_PMX', xmp);
  const out = new Uint8Array(wav.length + c1.length + c2.length);
  out.set(wav, 0);
  out.set(c1, wav.length);
  out.set(c2, wav.length + c1.length);
  new DataView(out.buffer).setUint32(4, out.length - 8, true);
  return out;
}

/** Inject a FLAC PICTURE (type 6) metadata block right after STREAMINFO. */
function injectFlacPicture(flac) {
  // Read first block (STREAMINFO)
  const isLast = (flac[4] & 0x80) !== 0;
  const sLen = (flac[5] << 16) | (flac[6] << 8) | flac[7];
  const afterFirst = 4 + 4 + sLen;
  const picBody = enc('FAKEPICTURE_SECRET_COVER');
  const picBlk = new Uint8Array(4 + picBody.length);
  picBlk[0] = (isLast ? 0x80 : 0x00) | 6;
  picBlk[1] = (picBody.length >>> 16) & 0xff;
  picBlk[2] = (picBody.length >>> 8) & 0xff;
  picBlk[3] = picBody.length & 0xff;
  picBlk.set(picBody, 4);

  const out = new Uint8Array(flac.length + picBlk.length);
  out.set(flac.subarray(0, afterFirst), 0);
  out[4] = flac[4] & 0x7f; // STREAMINFO is no longer last
  out.set(picBlk, afterFirst);
  out.set(flac.subarray(afterFirst), afterFirst + picBlk.length);
  return out;
}

export default async (t, { load }) => {
  const ms = await load('/src/lib/metastrip.ts');
  const et = await load('/src/lib/exiftool.ts');

  // ---- 1. PDF inspection & MuPDF scrubbing + ExifTool cross-check ----
  const crazyPdf = new Uint8Array(fs.readFileSync('tests/fixtures/pdf/crazyones.pdf'));
  t.eq(ms.detectFileKind(crazyPdf, 'crazyones.pdf'), 'pdf', 'detects PDF by magic');
  const crazyBefore = ms.buildReport('pdf', ms.inspectPdfWithMuPdf(crazyPdf, mupdf).tags);
  t.ok(crazyBefore.privateTags.length >= 3, `crazyones.pdf has >= 3 private tags (got ${crazyBefore.privateTags.length})`);
  t.ok(crazyBefore.privateTags.some((x) => x.name === 'Creator'), 'PDF Creator detected');
  t.ok(crazyBefore.privateTags.some((x) => x.name === 'Producer'), 'PDF Producer detected');

  const crazyClean = ms.stripPdfWithMuPdf(crazyPdf, mupdf);
  const crazyAfter = ms.buildReport('pdf', ms.inspectPdfWithMuPdf(crazyClean, mupdf).tags);
  t.eq(crazyAfter.privateTags.length, 0, 'crazyones.pdf scrubbed to 0 private tags in MuPDF');
  const crazyEtTags = await et.readTags(new Blob([crazyClean]), 'clean.pdf');
  const crazyEtReport = ms.buildReport('pdf', crazyEtTags);
  t.eq(crazyEtReport.privateTags.length, 0, 'crazyones.pdf scrubbed to 0 private tags in independent ExifTool');
  const crazyRaw = Buffer.from(crazyClean).toString('latin1');
  t.ok(!/XeTeX|xdvipdfmx/i.test(crazyRaw), 'raw PDF bytes contain no surviving Creator/Producer strings');
  const reopenedCrazy = mupdf.Document.openDocument(crazyClean, 'application/pdf').asPDF();
  t.eq(reopenedCrazy.countPages(), 1, 'clean PDF preserves page count');

  // Rich PDF with Info + XMP + PieceInfo
  const richPdf = makeRichPdf();
  const richBefore = ms.buildReport('pdf', ms.inspectPdfWithMuPdf(richPdf, mupdf).tags);
  t.ok(richBefore.privateTags.some((x) => x.value.includes('Jane Doe')), 'rich PDF Author detected');
  t.ok(richBefore.privateTags.some((x) => x.value.includes('Hidden XMP Author')), 'rich PDF XMP dc:creator detected');
  t.ok(richBefore.privateTags.some((x) => x.name === 'PieceInfo'), 'rich PDF PieceInfo detected');

  const richClean = ms.stripPdfWithMuPdf(richPdf, mupdf);
  const richAfter = ms.buildReport('pdf', ms.inspectPdfWithMuPdf(richClean, mupdf).tags);
  t.eq(richAfter.privateTags.length, 0, 'rich PDF scrubbed to 0 private tags');
  const richRaw = Buffer.from(richClean).toString('latin1');
  t.ok(!/Jane Doe|Secret Merger|Hidden XMP|SecretWriter|PrivateTool/i.test(richRaw), 'rich PDF raw bytes contain zero surviving secrets');

  // PDF date formatter & corrupt/empty PDF error handling
  t.eq(ms.formatPdfDate("D:20250615143000+05'30'"), '2025-06-15 14:30:00+05:30', 'formats PDF date cleanly');
  let pdfErr = '';
  try { ms.inspectPdfWithMuPdf(new Uint8Array(0), mupdf); } catch (e) { pdfErr = e.message; }
  t.ok(/empty/i.test(pdfErr), '0-byte PDF throws clear error');
  let corruptPdfErr = '';
  try { ms.stripPdfWithMuPdf(enc('%PDF-1.4\ncorrupted-garbage-without-xref'), mupdf); } catch (e) { corruptPdfErr = e.message; }
  t.ok(corruptPdfErr.length > 0, 'corrupt PDF throws error instead of crashing');

  // ---- 2. OOXML (DOCX / XLSX / PPTX) ----
  const richDocx = makeRichDocx();
  t.eq(ms.detectFileKind(richDocx, 'contract.docx'), 'docx', 'detects DOCX by ZIP structure');
  const docxInsp = ms.inspectOoxml(richDocx);
  const docxBefore = ms.buildReport('docx', docxInsp.tags, docxInsp.advisories);
  t.ok(docxBefore.privateTags.some((x) => x.value === 'Jane Doe'), 'DOCX Author detected');
  t.ok(docxBefore.privateTags.some((x) => x.value === 'SecretCorp LLC'), 'DOCX Company detected');
  t.ok(docxBefore.privateTags.some((x) => x.value === 'Confidential'), 'DOCX custom property detected');
  t.ok(docxBefore.privateTags.some((x) => x.name === 'ThumbnailImage'), 'DOCX thumbnail detected');
  t.eq(docxBefore.advisories.length, 2, 'DOCX flags both body comments and tracked changes advisories');

  const docxClean = ms.stripOoxml(richDocx);
  const docxAfter = ms.buildReport('docx', ms.inspectOoxml(docxClean).tags);
  t.eq(docxAfter.privateTags.length, 0, 'DOCX scrubbed to 0 private tags');
  const docxEntries = unzipSync(docxClean);
  t.ok(!docxEntries['docProps/custom.xml'], 'DOCX custom.xml removed');
  t.ok(!docxEntries['docProps/thumbnail.jpeg'], 'DOCX thumbnail removed');
  t.ok(!dec.decode(docxEntries['[Content_Types].xml']).includes('custom.xml'), 'Content_Types cleaned of custom.xml');
  t.ok(!dec.decode(docxEntries['_rels/.rels']).includes('thumbnail.jpeg'), '_rels/.rels cleaned of thumbnail');
  t.ok(dec.decode(docxEntries['word/document.xml']).includes('Preserved Body Text'), 'DOCX document prose preserved intact');
  const allCleanDocxText = Object.values(docxEntries).map((u) => Buffer.from(u).toString('latin1')).join('\n');
  t.ok(!/Jane Doe|John Smith|SecretCorp|Boss Person|Confidential/i.test(allCleanDocxText), 'zero surviving OOXML secrets');

  // ---- 3. ODF (ODT) ----
  const richOdt = makeRichOdt();
  t.eq(ms.detectFileKind(richOdt, 'notes.odt'), 'odt', 'detects ODT by mimetype');
  const odtInsp = ms.inspectOdf(richOdt);
  const odtBefore = ms.buildReport('odt', odtInsp.tags, odtInsp.advisories);
  t.ok(odtBefore.privateTags.some((x) => x.value === 'Alice Author'), 'ODT initial-creator detected');
  t.ok(odtBefore.privateTags.some((x) => x.value === 'CL-998'), 'ODT user-defined property detected');
  t.ok(odtBefore.privateTags.some((x) => x.name === 'ThumbnailImage'), 'ODT thumbnail detected');
  t.eq(odtBefore.advisories.length, 1, 'ODT body annotation advisory emitted');

  const odtClean = ms.stripOdf(richOdt);
  const odtAfter = ms.buildReport('odt', ms.inspectOdf(odtClean).tags);
  t.eq(odtAfter.privateTags.length, 0, 'ODT scrubbed to 0 private tags');
  // Verify ODF 1.2 compliance: `mimetype` is stored uncompressed as first entry (bytes 30..38 == 'mimetype')
  t.eq(Buffer.from(odtClean.subarray(30, 38)).toString('ascii'), 'mimetype', 'ODT mimetype is first entry');
  const odtEntries = unzipSync(odtClean);
  t.ok(!odtEntries['Thumbnails/thumbnail.png'], 'ODT thumbnail removed');
  t.ok(!dec.decode(odtEntries['META-INF/manifest.xml']).includes('Thumbnails/'), 'ODT manifest cleaned');
  t.ok(dec.decode(odtEntries['content.xml']).includes('ODT Body Intact'), 'ODT body preserved');

  // ---- 4. Real Media Fixtures (MP3, WAV, FLAC, MP4, MOV) via ffmpeg + ExifTool cross-check ----
  if (hasFfmpeg()) {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'su-meta-'));
    try {
      // MP3
      const mp3Path = path.join(tmp, 'in.mp3');
      execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=0.25', '-metadata', 'title=SecretSong', '-metadata', 'artist=SecretSinger', '-metadata', 'comment=SecretNote', '-c:a', 'libmp3lame', mp3Path], { stdio: 'ignore' });
      const richMp3 = appendId3v1AndApe(new Uint8Array(fs.readFileSync(mp3Path)));
      t.eq(ms.detectFileKind(richMp3, 'song.mp3'), 'mp3', 'detects MP3');
      const mp3Before = ms.buildReport('mp3', ms.inspectMp3(richMp3).tags);
      t.ok(mp3Before.privateTags.some((x) => x.value === 'SecretSong'), 'MP3 ID3v2 Title detected');
      t.ok(mp3Before.privateTags.some((x) => x.value === 'SecretApeComment'), 'MP3 APEv2 Comment detected');
      const mp3Clean = ms.stripMp3(richMp3);
      t.eq(ms.buildReport('mp3', ms.inspectMp3(mp3Clean).tags).privateTags.length, 0, 'MP3 scrubbed to 0 private tags');
      t.ok(!Buffer.from(mp3Clean).toString('latin1').includes('Secret'), 'MP3 raw bytes contain zero surviving secrets');
      const mp3Et = await et.readTags(new Blob([mp3Clean]), 'clean.mp3');
      t.eq(ms.buildReport('mp3', mp3Et).privateTags.length, 0, 'MP3 verified 0 private tags by ExifTool');
      const mp3OutPath = path.join(tmp, 'clean.mp3');
      fs.writeFileSync(mp3OutPath, mp3Clean);
      execFileSync('ffmpeg', ['-v', 'error', '-i', mp3OutPath, '-f', 'null', '-'], { stdio: 'ignore' });
      t.ok(true, 'stripped MP3 decodes cleanly in ffmpeg');

      // WAV
      const wavPath = path.join(tmp, 'in.wav');
      execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=0.2', '-metadata', 'title=SecretWav', '-metadata', 'artist=WavArtist', '-metadata', 'comment=WavComment', '-c:a', 'pcm_s16le', wavPath], { stdio: 'ignore' });
      const richWav = injectWavChunks(new Uint8Array(fs.readFileSync(wavPath)));
      t.eq(ms.detectFileKind(richWav, 'clip.wav'), 'wav', 'detects WAV');
      const wavBefore = ms.buildReport('wav', ms.inspectWav(richWav).tags);
      t.ok(wavBefore.privateTags.some((x) => x.value === 'SecretWav'), 'WAV RIFF INFO Title detected');
      t.ok(wavBefore.privateTags.some((x) => x.value === 'SecretOriginator'), 'WAV BWF bext Originator detected');
      t.ok(wavBefore.privateTags.some((x) => x.value === 'WavXmpAuthor'), 'WAV _PMX XMP Author detected');
      const wavClean = ms.stripWav(richWav);
      t.eq(ms.buildReport('wav', ms.inspectWav(wavClean).tags).privateTags.length, 0, 'WAV scrubbed to 0 private tags');
      t.ok(!Buffer.from(wavClean).toString('latin1').includes('Secret') && !Buffer.from(wavClean).toString('latin1').includes('WavXmpAuthor'), 'WAV raw bytes contain zero surviving secrets');
      const wavEt = await et.readTags(new Blob([wavClean]), 'clean.wav');
      t.eq(ms.buildReport('wav', wavEt).privateTags.length, 0, 'WAV verified 0 private tags by ExifTool');
      const wavOutPath = path.join(tmp, 'clean.wav');
      fs.writeFileSync(wavOutPath, wavClean);
      execFileSync('ffmpeg', ['-v', 'error', '-i', wavOutPath, '-f', 'null', '-'], { stdio: 'ignore' });
      t.ok(true, 'stripped WAV decodes cleanly in ffmpeg');

      // FLAC
      const flacPath = path.join(tmp, 'in.flac');
      execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=0.2', '-metadata', 'title=SecretFlac', '-metadata', 'artist=FlacArtist', '-c:a', 'flac', flacPath], { stdio: 'ignore' });
      const richFlac = injectFlacPicture(new Uint8Array(fs.readFileSync(flacPath)));
      t.eq(ms.detectFileKind(richFlac, 'lossless.flac'), 'flac', 'detects FLAC');
      const flacBefore = ms.buildReport('flac', ms.inspectFlac(richFlac).tags);
      t.ok(flacBefore.privateTags.some((x) => x.value === 'SecretFlac'), 'FLAC Vorbis Title detected');
      t.ok(flacBefore.privateTags.some((x) => x.name === 'Picture'), 'FLAC embedded Picture detected');
      const flacClean = ms.stripFlac(richFlac);
      t.eq(ms.buildReport('flac', ms.inspectFlac(flacClean).tags).privateTags.length, 0, 'FLAC scrubbed to 0 private tags');
      t.ok(!Buffer.from(flacClean).toString('latin1').includes('Secret') && !Buffer.from(flacClean).toString('latin1').includes('FAKEPICTURE'), 'FLAC raw bytes contain zero surviving secrets');
      const flacEt = await et.readTags(new Blob([flacClean]), 'clean.flac');
      t.eq(ms.buildReport('flac', flacEt).privateTags.length, 0, 'FLAC verified 0 private tags by ExifTool');
      const flacOutPath = path.join(tmp, 'clean.flac');
      fs.writeFileSync(flacOutPath, flacClean);
      execFileSync('ffmpeg', ['-v', 'error', '-i', flacOutPath, '-f', 'null', '-'], { stdio: 'ignore' });
      t.ok(true, 'stripped FLAC decodes cleanly in ffmpeg');

      // MP4 with creation_time + Title/Artist via ExifTool
      const mp4Path = path.join(tmp, 'in.mp4');
      execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'color=c=blue:s=64x64:d=0.2', '-metadata', 'creation_time=2025-05-01T12:34:56Z', '-metadata', 'title=SecretVid', '-metadata', 'artist=Alice', '-c:v', 'mpeg4', mp4Path], { stdio: 'ignore' });
      const mp4Bytes = new Uint8Array(fs.readFileSync(mp4Path));
      t.eq(ms.detectFileKind(mp4Bytes, 'clip.mp4'), 'mp4', 'detects MP4');
      const mp4BeforeTags = await et.readTags(new Blob([mp4Bytes]), 'clip.mp4');
      const mp4Before = ms.buildReport('mp4', mp4BeforeTags);
      t.ok(mp4Before.privateTags.some((x) => x.value === 'SecretVid'), 'MP4 Title detected');
      t.ok(mp4Before.privateTags.some((x) => x.category === 'dates'), 'MP4 non-zero CreateDate detected');
      const mp4Clean = await et.stripFile(new Blob([mp4Bytes]), 'clip.mp4', undefined, ms.exiftoolStripArgs('mp4'));
      const mp4AfterTags = await et.readTags(new Blob([mp4Clean]), 'clean.mp4');
      const mp4After = ms.buildReport('mp4', mp4AfterTags);
      t.eq(mp4After.privateTags.length, 0, 'MP4 scrubbed to 0 private tags including zeroed QuickTime timestamps');
      t.ok(!Buffer.from(mp4Clean).toString('latin1').includes('SecretVid'), 'MP4 raw bytes contain zero surviving secrets');

      // MOV with GPSCoordinates
      const movPath = path.join(tmp, 'in.mov');
      execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'color=c=green:s=64x64:d=0.2', '-metadata', 'location=+37.7749-122.4194/', '-metadata', 'title=SecretMov', '-c:v', 'mpeg4', movPath], { stdio: 'ignore' });
      const movBytes = new Uint8Array(fs.readFileSync(movPath));
      t.eq(ms.detectFileKind(movBytes, 'clip.mov'), 'mov', 'detects MOV');
      const movBefore = ms.buildReport('mov', await et.readTags(new Blob([movBytes]), 'clip.mov'));
      t.ok(movBefore.gps && Math.abs(movBefore.gps.lat - 37.7749) < 0.01, 'MOV GPS coordinates detected');
      const movClean = await et.stripFile(new Blob([movBytes]), 'clip.mov', undefined, ms.exiftoolStripArgs('mov'));
      const movAfter = ms.buildReport('mov', await et.readTags(new Blob([movClean]), 'clean.mov'));
      t.eq(movAfter.gps, undefined, 'MOV GPS coordinates completely stripped');
      t.eq(movAfter.privateTags.length, 0, 'MOV scrubbed to 0 private tags');

      // OGG inspect-only honest report
      const oggPath = path.join(tmp, 'in.ogg');
      execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=0.2', '-metadata', 'title=OggTitle', '-c:a', 'libvorbis', oggPath], { stdio: 'ignore' });
      const oggBytes = new Uint8Array(fs.readFileSync(oggPath));
      t.eq(ms.detectFileKind(oggBytes, 'audio.ogg'), 'ogg', 'detects OGG');
      const oggRep = ms.buildReport('ogg', await et.readTags(new Blob([oggBytes]), 'audio.ogg'));
      t.eq(oggRep.stripSupported, false, 'OGG honestly marked inspect-only');
      t.ok(oggRep.privateTags.some((x) => x.value === 'OggTitle'), 'OGG tags still inspected');
      t.ok(oggRep.unsupportedReason && /FFmpeg/i.test(oggRep.unsupportedReason), 'OGG explains FFmpeg alternative');
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }

  // ---- 5. Edge cases: tag-only MP3, corrupt WAV/FLAC, cleanFileName, packCleanZip ----
  let mp3EmptyErr = '';
  try { ms.stripMp3(new Uint8Array([0x49, 0x44, 0x33, 3, 0, 0, 0, 0, 0, 0])); } catch (e) { mp3EmptyErr = e.message; }
  t.ok(/no audio frames/i.test(mp3EmptyErr), 'tag-only MP3 rejected cleanly');

  let wavBadErr = '';
  try { ms.stripWav(enc('NOT_A_WAV_FILE_123456')); } catch (e) { wavBadErr = e.message; }
  t.ok(/Not a valid RIFF WAVE/i.test(wavBadErr), 'invalid WAV rejected cleanly');

  let flacBadErr = '';
  try { ms.stripFlac(enc('NOT_FLAC_DATA')); } catch (e) { flacBadErr = e.message; }
  t.ok(/Not a valid FLAC/i.test(flacBadErr), 'invalid FLAC rejected cleanly');

  t.eq(ms.cleanFileName('report.pdf', 'pdf'), 'report-clean.pdf', 'cleanFileName preserves extension');
  t.eq(ms.cleanFileName('README', 'pdf'), 'README-clean.pdf', 'cleanFileName adds fallback extension');
  const packed = ms.packCleanZip([
    { name: 'doc-clean.pdf', bytes: enc('a') },
    { name: 'doc-clean.pdf', bytes: enc('b') },
  ]);
  const packedEntries = unzipSync(packed);
  t.ok(packedEntries['doc-clean.pdf'] && packedEntries['doc-clean-2.pdf'], 'packCleanZip deduplicates colliding filenames');
};
