// Universal Metadata Remover core engine (potentials #36 — Security, PC + mobile).
// Pure functions for container detection, privacy risk classification, and lossless/WASM metadata inspection & removal:
//  - Images (JPEG, PNG, WebP, GIF, TIFF, HEIC, AVIF) & ISO-BMFF video/audio (MP4, MOV, M4A, M4V, 3GP): ExifTool WASM
//  - PDF: MuPDF WASM (ExifTool's zeroperl build cannot write PDFs because overload.pm requires dynamic mro loading)
//  - Office OOXML (DOCX, XLSX, PPTX) & OpenDocument (ODT, ODS, ODP): fflate ZIP + XML property scrubbing
//  - MP3 (ID3v2.2/v2.3/v2.4, ID3v1/v1.1/TAG+, APEv1/v2), WAV (RIFF INFO/ID3/bext/XMP/iXML), FLAC (Vorbis Comment/Picture):
//    lossless binary frame-preserving container scrubbers (ExifTool reads them but cannot write them)
//  - Inspect-only containers (OGG, MKV, WebM, AVI, BMP, RAW): ExifTool inspection + honest disclosure.
import { unzipSync, zipSync, type Zippable } from 'fflate';
import { STRIP_ARGS, gpsOf, type Gps, type Tags, type Value } from './photoinfo';

export type FileKind =
  | 'pdf' | 'docx' | 'xlsx' | 'pptx' | 'ooxml' | 'odt' | 'ods' | 'odp' | 'odf'
  | 'jpeg' | 'png' | 'webp' | 'gif' | 'tiff' | 'heic' | 'avif' | 'bmp'
  | 'mp4' | 'mov' | 'm4a' | 'm4v' | '3gp'
  | 'mp3' | 'wav' | 'flac' | 'ogg' | 'mkv' | 'webm' | 'avi'
  | 'unknown';

export type StripEngine =
  | 'exiftool-image' | 'exiftool-qt' | 'mupdf' | 'ooxml' | 'odf' | 'mp3' | 'wav' | 'flac' | 'inspect-only';

export type RiskCategory = 'location' | 'identity' | 'device' | 'dates' | 'embedded' | 'other';

export interface MetaTag {
  group: string;
  name: string;
  key: string;
  value: string;
  category: RiskCategory | 'technical';
}

export interface MetadataReport {
  kind: FileKind;
  formatLabel: string;
  mime: string;
  ext: string;
  engine: StripEngine;
  stripSupported: boolean;
  engineLabel: string;
  unsupportedReason?: string;
  privateTags: MetaTag[];
  technicalTags: MetaTag[];
  gps?: Gps;
  summaryBullets: string[];
  advisories: string[];
  warning?: string;
}

export interface StripOptions {
  /** Keep ICC colour profile & EXIF orientation on photos so colours and rotation stay right. */
  keepColorAndOrientation?: boolean;
}

const utf8Dec = new TextDecoder('utf-8', { fatal: false });
const utf8Enc = new TextEncoder();
const latin1Dec = new TextDecoder('latin1');

const FORMAT_INFO: Record<FileKind, { label: string; mime: string; ext: string; engine: StripEngine; engineLabel: string; unsupported?: string }> = {
  pdf:     { label: 'PDF document',         mime: 'application/pdf',   ext: 'pdf',  engine: 'mupdf',          engineLabel: 'MuPDF WASM (Info, XMP, PieceInfo & ID scrub)' },
  docx:    { label: 'Word document (DOCX)', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', ext: 'docx', engine: 'ooxml', engineLabel: 'OOXML property & thumbnail scrubber' },
  xlsx:    { label: 'Excel workbook (XLSX)',mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', ext: 'xlsx', engine: 'ooxml', engineLabel: 'OOXML property & thumbnail scrubber' },
  pptx:    { label: 'PowerPoint (PPTX)',    mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', ext: 'pptx', engine: 'ooxml', engineLabel: 'OOXML property & thumbnail scrubber' },
  ooxml:   { label: 'Office XML document',  mime: 'application/zip',   ext: 'docx', engine: 'ooxml',          engineLabel: 'OOXML property & thumbnail scrubber' },
  odt:     { label: 'OpenDocument Text',    mime: 'application/vnd.oasis.opendocument.text', ext: 'odt', engine: 'odf', engineLabel: 'ODF meta.xml & thumbnail scrubber' },
  ods:     { label: 'OpenDocument Sheet',   mime: 'application/vnd.oasis.opendocument.spreadsheet', ext: 'ods', engine: 'odf', engineLabel: 'ODF meta.xml & thumbnail scrubber' },
  odp:     { label: 'OpenDocument Slides',  mime: 'application/vnd.oasis.opendocument.presentation', ext: 'odp', engine: 'odf', engineLabel: 'ODF meta.xml & thumbnail scrubber' },
  odf:     { label: 'OpenDocument file',    mime: 'application/zip',   ext: 'odt',  engine: 'odf',            engineLabel: 'ODF meta.xml & thumbnail scrubber' },
  jpeg:    { label: 'JPEG image',           mime: 'image/jpeg',        ext: 'jpg',  engine: 'exiftool-image', engineLabel: 'ExifTool WASM (lossless image strip)' },
  png:     { label: 'PNG image',            mime: 'image/png',         ext: 'png',  engine: 'exiftool-image', engineLabel: 'ExifTool WASM (lossless image strip)' },
  webp:    { label: 'WebP image',           mime: 'image/webp',        ext: 'webp', engine: 'exiftool-image', engineLabel: 'ExifTool WASM (lossless image strip)' },
  gif:     { label: 'GIF image',            mime: 'image/gif',         ext: 'gif',  engine: 'exiftool-image', engineLabel: 'ExifTool WASM (lossless image strip)' },
  tiff:    { label: 'TIFF image',           mime: 'image/tiff',        ext: 'tif',  engine: 'exiftool-image', engineLabel: 'ExifTool WASM (lossless image strip)' },
  heic:    { label: 'HEIC / HEIF photo',    mime: 'image/heic',        ext: 'heic', engine: 'exiftool-image', engineLabel: 'ExifTool WASM (lossless image strip)' },
  avif:    { label: 'AVIF image',           mime: 'image/avif',        ext: 'avif', engine: 'exiftool-image', engineLabel: 'ExifTool WASM (lossless image strip)' },
  bmp:     { label: 'BMP image',            mime: 'image/bmp',         ext: 'bmp',  engine: 'inspect-only',   engineLabel: 'Inspect only', unsupported: 'BMP files carry minimal header metadata and ExifTool does not rewrite BMP; convert to PNG or JPEG if needed.' },
  mp4:     { label: 'MP4 video',            mime: 'video/mp4',         ext: 'mp4',  engine: 'exiftool-qt',    engineLabel: 'ExifTool WASM (lossless MP4/QuickTime strip + zero timestamps)' },
  mov:     { label: 'QuickTime MOV video',  mime: 'video/quicktime',   ext: 'mov',  engine: 'exiftool-qt',    engineLabel: 'ExifTool WASM (lossless MP4/QuickTime strip + zero timestamps)' },
  m4a:     { label: 'M4A audio',            mime: 'audio/mp4',         ext: 'm4a',  engine: 'exiftool-qt',    engineLabel: 'ExifTool WASM (lossless MP4/QuickTime strip + zero timestamps)' },
  m4v:     { label: 'M4V video',            mime: 'video/x-m4v',       ext: 'm4v',  engine: 'exiftool-qt',    engineLabel: 'ExifTool WASM (lossless MP4/QuickTime strip + zero timestamps)' },
  '3gp':   { label: '3GP video',            mime: 'video/3gpp',        ext: '3gp',  engine: 'exiftool-qt',    engineLabel: 'ExifTool WASM (lossless MP4/QuickTime strip + zero timestamps)' },
  mp3:     { label: 'MP3 audio',            mime: 'audio/mpeg',        ext: 'mp3',  engine: 'mp3',            engineLabel: 'Lossless MP3 tag scrubber (ID3v2 / ID3v1 / APEv2)' },
  wav:     { label: 'WAV audio',            mime: 'audio/wav',         ext: 'wav',  engine: 'wav',            engineLabel: 'Lossless RIFF WAVE metadata chunk scrubber' },
  flac:    { label: 'FLAC audio',           mime: 'audio/flac',        ext: 'flac', engine: 'flac',           engineLabel: 'Lossless FLAC metadata block scrubber' },
  ogg:     { label: 'OGG audio',            mime: 'audio/ogg',         ext: 'ogg',  engine: 'inspect-only',   engineLabel: 'Inspect only', unsupported: 'Lossless OGG page rewriting is not supported here — use the FFmpeg tab with -map_metadata -1 to produce a clean copy.' },
  mkv:     { label: 'Matroska MKV video',   mime: 'video/x-matroska',  ext: 'mkv',  engine: 'inspect-only',   engineLabel: 'Inspect only', unsupported: 'ExifTool can inspect MKV metadata, but lossless rewriting is not supported — use the FFmpeg tab (-c copy -map_metadata -1).' },
  webm:    { label: 'WebM video',           mime: 'video/webm',        ext: 'webm', engine: 'inspect-only',   engineLabel: 'Inspect only', unsupported: 'ExifTool can inspect WebM metadata, but lossless rewriting is not supported — use the FFmpeg tab (-c copy -map_metadata -1).' },
  avi:     { label: 'AVI video',            mime: 'video/x-msvideo',   ext: 'avi',  engine: 'inspect-only',   engineLabel: 'Inspect only', unsupported: 'ExifTool can inspect AVI metadata, but lossless rewriting is not supported — use the FFmpeg tab (-c copy -map_metadata -1).' },
  unknown: { label: 'Other file',           mime: 'application/octet-stream', ext: 'bin', engine: 'inspect-only', engineLabel: 'Inspect only', unsupported: 'Lossless metadata stripping is not supported for this file format.' },
};

export function formatInfoOf(kind: FileKind) { return FORMAT_INFO[kind]; }

const extOf = (name: string): string => (/\.([A-Za-z0-9]{1,8})$/.exec(name)?.[1] || '').toLowerCase();
const ascii = (b: Uint8Array, off: number, len: number): string => {
  if (off < 0 || off + len > b.length) return '';
  let s = '';
  for (let i = 0; i < len; i++) s += String.fromCharCode(b[off + i]);
  return s;
};
const u16be = (b: Uint8Array, o: number) => (b[o] << 8) | b[o + 1];
const u32be = (b: Uint8Array, o: number) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
const u32le = (b: Uint8Array, o: number) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;
const w32le = (b: Uint8Array, o: number, v: number) => {
  b[o] = v & 0xff; b[o + 1] = (v >>> 8) & 0xff; b[o + 2] = (v >>> 16) & 0xff; b[o + 3] = (v >>> 24) & 0xff;
};

/** Detect container format by magic bytes first, falling back to extension when needed. */
export function detectFileKind(bytes: Uint8Array, name = ''): FileKind {
  const ext = extOf(name);
  if (bytes.length === 0) return 'unknown';

  // PDF: "%PDF-" anywhere in the first 1024 bytes
  const headStr = latin1Dec.decode(bytes.subarray(0, Math.min(bytes.length, 1024)));
  if (headStr.includes('%PDF-')) return 'pdf';

  // Images by magic
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg';
  if (bytes.length >= 8 && bytes[0] === 0x89 && ascii(bytes, 1, 3) === 'PNG' && bytes[4] === 0x0d && bytes[5] === 0x0a) return 'png';
  if (bytes.length >= 12 && ascii(bytes, 0, 4) === 'RIFF') {
    const sub = ascii(bytes, 8, 4);
    if (sub === 'WEBP') return 'webp';
    if (sub === 'WAVE') return 'wav';
    if (sub === 'AVI ') return 'avi';
  }
  if (bytes.length >= 6 && (ascii(bytes, 0, 6) === 'GIF87a' || ascii(bytes, 0, 6) === 'GIF89a')) return 'gif';
  if (bytes.length >= 4 && ((bytes[0] === 0x49 && bytes[1] === 0x49 && bytes[2] === 0x2a && bytes[3] === 0x00) || (bytes[0] === 0x4d && bytes[1] === 0x4d && bytes[2] === 0x00 && bytes[3] === 0x2a))) return 'tiff';
  if (bytes.length >= 2 && ascii(bytes, 0, 2) === 'BM') return 'bmp';

  // ISO BMFF (HEIC, AVIF, MP4, MOV, M4A, M4V, 3GP)
  if (bytes.length >= 12 && ascii(bytes, 4, 4) === 'ftyp') {
    const major = ascii(bytes, 8, 4);
    const boxSize = Math.min(u32be(bytes, 0), bytes.length, 64);
    const brands: string[] = [major];
    for (let o = 16; o + 4 <= boxSize; o += 4) brands.push(ascii(bytes, o, 4));
    if (brands.some((b) => /^(avif|avis)$/.test(b))) return 'avif';
    if (brands.some((b) => /^(heic|heix|hevc|hevx|mif1|msf1)$/.test(b))) return 'heic';
    if (major === 'qt  ' || ext === 'mov') return 'mov';
    if (major === 'M4A ' || ext === 'm4a') return 'm4a';
    if (major === 'M4V ' || ext === 'm4v') return 'm4v';
    if (/^3g/.test(major) || ext === '3gp') return '3gp';
    return 'mp4';
  }

  // FLAC / OGG / EBML (MKV/WebM)
  if (bytes.length >= 4 && ascii(bytes, 0, 4) === 'fLaC') return 'flac';
  if (bytes.length >= 4 && ascii(bytes, 0, 4) === 'OggS') return 'ogg';
  if (bytes.length >= 4 && bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) {
    return ext === 'webm' || headStr.includes('webm') ? 'webm' : 'mkv';
  }

  // ZIP-based Office (OOXML / ODF)
  if (bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && (bytes[2] === 0x03 || bytes[2] === 0x05)) {
    try {
      const entries = unzipSync(bytes);
      const keys = Object.keys(entries);
      if (entries['mimetype']) {
        const mt = utf8Dec.decode(entries['mimetype']).trim();
        if (mt.startsWith('application/vnd.oasis.opendocument.text')) return 'odt';
        if (mt.startsWith('application/vnd.oasis.opendocument.spreadsheet')) return 'ods';
        if (mt.startsWith('application/vnd.oasis.opendocument.presentation')) return 'odp';
        if (mt.startsWith('application/vnd.oasis.opendocument.')) return 'odf';
      }
      if (entries['[Content_Types].xml']) {
        if (keys.some((k) => k.startsWith('word/')) || ext === 'docx' || ext === 'docm' || ext === 'dotx') return 'docx';
        if (keys.some((k) => k.startsWith('xl/')) || ext === 'xlsx' || ext === 'xlsm' || ext === 'xltx') return 'xlsx';
        if (keys.some((k) => k.startsWith('ppt/')) || ext === 'pptx' || ext === 'pptm' || ext === 'potx') return 'pptx';
        if (keys.some((k) => k.startsWith('docProps/'))) return 'ooxml';
      }
      if (entries['meta.xml'] && entries['content.xml']) {
        if (ext === 'ods') return 'ods';
        if (ext === 'odp') return 'odp';
        return 'odt';
      }
    } catch {
      // Corrupt ZIP — fall back to extension so the tool reports a clean error when inspecting/stripping
      if (ext === 'docx' || ext === 'docm') return 'docx';
      if (ext === 'xlsx' || ext === 'xlsm') return 'xlsx';
      if (ext === 'pptx' || ext === 'pptm') return 'pptx';
      if (ext === 'odt') return 'odt';
      if (ext === 'ods') return 'ods';
      if (ext === 'odp') return 'odp';
    }
  }

  // MP3: leading ID3v2 header or MPEG sync frame (or trailing ID3v1/APE with .mp3 extension)
  if (bytes.length >= 10 && ascii(bytes, 0, 3) === 'ID3' && bytes[3] >= 2 && bytes[3] <= 4 && bytes[4] !== 0xff) {
    return 'mp3';
  }
  if (ext === 'mp3' && bytes.length >= 4 && ((bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0) || (bytes.length >= 128 && ascii(bytes, bytes.length - 128, 3) === 'TAG'))) {
    return 'mp3';
  }

  // Extension fallback for less obvious containers
  const extMap: Record<string, FileKind> = {
    pdf: 'pdf', docx: 'docx', xlsx: 'xlsx', pptx: 'pptx', odt: 'odt', ods: 'ods', odp: 'odp',
    jpg: 'jpeg', jpeg: 'jpeg', png: 'png', webp: 'webp', gif: 'gif', tif: 'tiff', tiff: 'tiff',
    heic: 'heic', heif: 'heic', avif: 'avif', bmp: 'bmp',
    mp4: 'mp4', mov: 'mov', m4a: 'm4a', m4v: 'm4v', '3gp': '3gp',
    mp3: 'mp3', wav: 'wav', flac: 'flac', ogg: 'ogg', oga: 'ogg', mkv: 'mkv', webm: 'webm', avi: 'avi',
  };
  return extMap[ext] ?? 'unknown';
}

/** ExifTool arguments for lossless stripping of ExifTool-supported formats. */
export function exiftoolStripArgs(kind: FileKind, opts: StripOptions = {}): string[] {
  const info = FORMAT_INFO[kind];
  if (info.engine === 'exiftool-qt') {
    // -all= clears ItemList/UserData/XMP/GPS; explicitly zero the 6 binary mvhd/tkhd/mdhd header timestamps
    // without creating synthetic ItemList/Keys atoms.
    return [
      '-q', '-q', '-m', '-all=',
      '-QuickTime:CreateDate=0000:00:00 00:00:00',
      '-QuickTime:ModifyDate=0000:00:00 00:00:00',
      '-QuickTime:TrackCreateDate=0000:00:00 00:00:00',
      '-QuickTime:TrackModifyDate=0000:00:00 00:00:00',
      '-QuickTime:MediaCreateDate=0000:00:00 00:00:00',
      '-QuickTime:MediaModifyDate=0000:00:00 00:00:00',
    ];
  }
  if (opts.keepColorAndOrientation !== false) {
    return [...STRIP_ARGS];
  }
  return ['-q', '-q', '-m', '-all='];
}

// ============================================================================
// Privacy risk classification & tag normalization
// ============================================================================

const ZERO_DATE_RE = /^0000[:/-]00[:/-]00([ T]00:00:00(\.\d+)?(Z|[+-]00:00)?)?$/;

const TECHNICAL_GROUPS = new Set([
  'SourceFile', 'System', 'ExifTool', 'File', 'JFIF', 'JFXX',
  'ICC-header', 'ICC_Profile', 'ICC-view', 'ICC-meas', 'ICC-meta',
  'VP8', 'VP8L', 'VP8X', 'BMP', 'Adobe', 'APP14', 'PNG-pHYs',
]);

const TECHNICAL_TAGS_BY_GROUP: Record<string, Set<string>> = {
  PNG: new Set(['ImageWidth', 'ImageHeight', 'BitDepth', 'ColorType', 'Compression', 'Filter', 'Interlace', 'SRGBRendering', 'Gamma', 'WhitePointX', 'WhitePointY', 'RedX', 'RedY', 'GreenX', 'GreenY', 'BlueX', 'BlueY', 'PixelsPerUnitX', 'PixelsPerUnitY', 'PixelUnits', 'BackgroundColor', 'SignificantBits', 'Palette', 'Transparency', 'AnimationFrames', 'AnimationPlays']),
  GIF: new Set(['GIFVersion', 'ImageWidth', 'ImageHeight', 'HasColorMap', 'ColorResolutionDepth', 'BitsPerPixel', 'BackgroundColor', 'AnimationIterations', 'FrameCount', 'Duration']),
  PDF: new Set(['PDFVersion', 'Linearized', 'PageCount', 'MediaBox', 'CropBox', 'Encryption', 'PageLayout', 'PageMode', 'HasXFA', 'TaggedPDF', 'Language']),
  QuickTime: new Set(['MajorBrand', 'MinorVersion', 'CompatibleBrands', 'MovieDataSize', 'MovieDataOffset', 'MediaDataSize', 'MediaDataOffset', 'MovieHeaderVersion', 'TimeScale', 'Duration', 'PreferredRate', 'PreferredVolume', 'PreviewTime', 'PreviewDuration', 'PosterTime', 'SelectionTime', 'SelectionDuration', 'CurrentTime', 'NextTrackID', 'MatrixStructure', 'Rotation', 'MediaHeaderVersion', 'MediaTimeScale', 'MediaDuration', 'MediaLanguageCode', 'TrackHeaderVersion', 'TrackID', 'TrackDuration', 'TrackLayer', 'TrackVolume', 'ImageWidth', 'ImageHeight', 'GraphicsMode', 'OpColor', 'CompressorID', 'CompressorName', 'VendorID', 'HandlerVendorID', 'SourceImageWidth', 'SourceImageHeight', 'XResolution', 'YResolution', 'BitDepth', 'PixelAspectRatio', 'VideoFrameRate', 'Balance', 'AudioFormat', 'AudioChannels', 'AudioBitsPerSample', 'AudioSampleRate', 'PurchaseFileFormat', 'HandlerClass', 'HandlerType', 'HandlerDescription', 'MetaFormat', 'LayoutFlags', 'AudioChannelLayout', 'BufferSize', 'MaxBitrate', 'AvgBitrate', 'AverageBitrate']),
  RIFF: new Set(['Encoding', 'NumChannels', 'SampleRate', 'AvgBytesPerSec', 'BitsPerSample', 'FrameRate', 'MaxDataRate', 'FrameCount', 'StreamCount', 'ImageWidth', 'ImageHeight', 'StreamType', 'VideoCodec', 'VideoFrameRate', 'VideoFrameCount', 'Quality', 'SampleSize', 'AudioCodec', 'AudioSampleRate', 'AudioSampleCount']),
  FLAC: new Set(['BlockSizeMin', 'BlockSizeMax', 'FrameSizeMin', 'FrameSizeMax', 'SampleRate', 'Channels', 'BitsPerSample', 'TotalSamples', 'MD5Signature']),
  MPEG: new Set(['MPEGAudioVersion', 'AudioLayer', 'AudioBitrate', 'SampleRate', 'ChannelMode', 'MSStereo', 'IntensityStereo', 'CopyrightFlag', 'OriginalMedia', 'Emphasis', 'VBRFrames', 'VBRBytes', 'VBRScale', 'Quality', 'LameMethod', 'LameLowPassFilter', 'LameVBRQuality', 'LameQuality']),
  Vorbis: new Set(['VorbisVersion', 'AudioChannels', 'SampleRate', 'NominalBitrate', 'MaximumBitrate', 'MinimumBitrate']),
  Matroska: new Set(['EBMLVersion', 'EBMLReadVersion', 'DocType', 'DocTypeVersion', 'DocTypeReadVersion', 'TimecodeScale', 'Duration', 'TrackNumber', 'TrackUID', 'TrackType', 'CodecID', 'ImageWidth', 'ImageHeight', 'AudioChannels', 'AudioSampleRate', 'AudioBitsPerSample']),
  Composite: new Set(['ImageSize', 'Megapixels', 'AvgBitrate', 'Duration', 'Rotation', 'ShutterSpeed', 'Aperture', 'LightValue', 'ScaleFactor35efl', 'CircleOfConfusion', 'FOV', 'FocalLength35efl', 'HyperfocalDistance']),
};

const PHOTO_PRESERVED_TECHNICAL = new Set(['Orientation', 'XResolution', 'YResolution', 'ResolutionUnit', 'YCbCrPositioning', 'ExifByteOrder', 'ColorSpace', 'ExifImageWidth', 'ExifImageHeight']);

const LOCATION_RE = /(^GPS|Latitude|Longitude|Altitude|Location|City|Country|State|Province|Sub-location|Coordinates)/i;
const IDENTITY_RE = /(Author|Creator|Artist|Owner|LastModifiedBy|Manager|Company|Copyright|Rights|By-line|PersonInImage|RegionName|Comment|Description|Subject|Title|Keywords|Caption|Album|Genre|Composer|Performer|Lyrics|Publisher|UserDefined|Custom|Category|HyperlinkBase|Email|Phone)/i;
const DEVICE_RE = /(Make|Model|Lens|SerialNumber|Software|CreatorTool|Producer|Application|AppVersion|Encoder|Vendor|Template|HistorySoftwareAgent|ProcessingSoftware|HandlerVendorID|WritingApp|MuxingApp|Generator|Originator|Device|HostComputer|Camera)/i;
const DATE_RE = /(Date|Time|Created|Modified|Year|Timestamp|OriginationDate|EditingDuration|EditingCycles|TotalTime|Revision)/i;
const EMBEDDED_RE = /(Thumbnail|PreviewImage|JpgFromRaw|OtherImage|MPImage|Picture|PieceInfo|DocumentID|InstanceID|OriginalDocumentID|FileID|TrailerID|CoverArt|APIC|PIC)/i;

const showVal = (v: Value): string => (
  Array.isArray(v) ? v.map(showVal).join(', ')
    : v !== null && typeof v === 'object' ? JSON.stringify(v)
      : String(v)
);

function splitTagKey(key: string): [string, string] {
  const i = key.indexOf(':');
  return i < 0 ? ['', key] : [key.slice(0, i), key.slice(i + 1)];
}

export function classifyTag(group: string, name: string, value: string, kind: FileKind): RiskCategory | 'technical' | 'skip' {
  const trimmed = value.trim();
  if (!trimmed) return 'skip';
  if (/^(SourceFile|System|ExifTool)$/.test(group)) return 'skip';
  if (ZERO_DATE_RE.test(trimmed)) return 'skip';

  // Keep GPS from Composite even though Composite is usually technical
  if (group === 'Composite') {
    return LOCATION_RE.test(name) ? 'location' : 'technical';
  }
  if (TECHNICAL_GROUPS.has(group)) return 'technical';
  if (group.startsWith('Track') && /^(Track|Media)(HeaderVersion|ID|Duration|Layer|Volume|TimeScale|LanguageCode)$/.test(name)) return 'technical';
  if (group.startsWith('Track') && (TECHNICAL_TAGS_BY_GROUP.QuickTime.has(name))) return 'technical';

  const techSet = TECHNICAL_TAGS_BY_GROUP[group];
  if (techSet && techSet.has(name)) return 'technical';
  if ((kind === 'jpeg' || kind === 'png' || kind === 'webp' || kind === 'tiff' || kind === 'heic' || kind === 'avif') && PHOTO_PRESERVED_TECHNICAL.has(name)) {
    return 'technical';
  }
  if (group === 'IFD0' && /^(ImageWidth|ImageHeight|BitsPerSample|Compression|PhotometricInterpretation|SamplesPerPixel|PlanarConfiguration|StripOffsets|RowsPerStrip|StripByteCounts)$/.test(name)) {
    return 'technical';
  }

  if (LOCATION_RE.test(name)) return 'location';
  if (EMBEDDED_RE.test(name)) return 'embedded';
  if (IDENTITY_RE.test(name)) return 'identity';
  if (DEVICE_RE.test(name)) return 'device';
  if (DATE_RE.test(name)) return 'dates';
  return 'other';
}

export function buildReport(
  kind: FileKind,
  rawTags: Tags,
  advisories: string[] = [],
  warning?: string,
): MetadataReport {
  const info = FORMAT_INFO[kind];
  const privateTags: MetaTag[] = [];
  const technicalTags: MetaTag[] = [];
  const seen = new Set<string>();

  for (const [k, raw] of Object.entries(rawTags)) {
    if (raw === undefined || raw === null) continue;
    const value = showVal(raw).trim();
    if (!value) continue;
    const [group, name] = splitTagKey(k);
    if (!group) continue;
    const cat = classifyTag(group, name, value, kind);
    if (cat === 'skip') continue;
    const dedupKey = `${group}:${name}:${value}`;
    if (seen.has(dedupKey)) continue;
    seen.add(dedupKey);
    const tag: MetaTag = { group, name, key: k, value, category: cat };
    if (cat === 'technical') technicalTags.push(tag);
    else privateTags.push(tag);
  }

  // Sort private tags by severity: location → identity → device → embedded → dates → other
  const order: Record<RiskCategory, number> = { location: 0, identity: 1, device: 2, embedded: 3, dates: 4, other: 5 };
  privateTags.sort((a, b) => (order[a.category as RiskCategory] - order[b.category as RiskCategory]) || a.key.localeCompare(b.key));

  const gps = gpsOf(rawTags);
  const hasCat = (c: RiskCategory) => privateTags.some((t) => t.category === c);
  const summaryBullets: string[] = [];
  if (gps || hasCat('location')) summaryBullets.push('Location or GPS coordinates');
  if (hasCat('identity')) summaryBullets.push('Names, author, title, company, comments or descriptions');
  if (hasCat('device')) summaryBullets.push('Camera, device, software, app or encoder fingerprints');
  if (hasCat('dates')) summaryBullets.push('Creation, capture or modification dates and editing history');
  if (hasCat('embedded')) summaryBullets.push('Embedded preview thumbnails, cover art or tracking IDs');
  if (!summaryBullets.length && privateTags.length) summaryBullets.push(`${privateTags.length} other metadata tag${privateTags.length === 1 ? '' : 's'}`);

  const warnText = warning || (typeof rawTags['ExifTool:Warning'] === 'string' ? rawTags['ExifTool:Warning'] : undefined);

  return {
    kind,
    formatLabel: info.label,
    mime: info.mime,
    ext: info.ext,
    engine: info.engine,
    stripSupported: info.engine !== 'inspect-only',
    engineLabel: info.engineLabel,
    unsupportedReason: info.unsupported,
    privateTags,
    technicalTags,
    gps,
    summaryBullets,
    advisories,
    warning: warnText,
  };
}

// ============================================================================
// XML helper (lightweight, pure TS — works identically in Node and browsers)
// ============================================================================

function unescapeXml(s: string): string {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&amp;/g, '&');
}

/** Extract leaf XML tags `<ns:Tag>text</ns:Tag>` (and `<rdf:li>text</rdf:li>` inside XMP containers). */
function extractXmlPairs(xml: string, group: string): Tags {
  const out: Tags = {};
  // Handle RDF lists inside XMP containers: <dc:creator><rdf:Seq><rdf:li>Name</rdf:li></rdf:Seq></dc:creator>
  const containerRe = /<([A-Za-z0-9_-]+):([A-Za-z0-9_-]+)(?:\s[^>]*)?>\s*<rdf:(?:Seq|Bag|Alt)[^>]*>([\s\S]*?)<\/rdf:(?:Seq|Bag|Alt)>\s*<\/\1:\2>/g;
  let m: RegExpExecArray | null;
  while ((m = containerRe.exec(xml))) {
    const [, , tag, inner] = m;
    const items: string[] = [];
    const liRe = /<rdf:li(?:\s[^>]*)?>([^<]+)<\/rdf:li>/g;
    let lm: RegExpExecArray | null;
    while ((lm = liRe.exec(inner))) {
      const v = unescapeXml(lm[1]).trim();
      if (v) items.push(v);
    }
    if (items.length) out[`${group}:${tag}`] = items.join(', ');
  }
  // Simple leaf tags: <ns:Tag>value</ns:Tag> or <Tag>value</Tag>
  const leafRe = /<(?:[A-Za-z0-9_-]+:)?([A-Za-z0-9_-]+)(?:\s[^>]*)?>([^<]+)<\/(?:[A-Za-z0-9_-]+:)?\1>/g;
  while ((m = leafRe.exec(xml))) {
    const [, tag, raw] = m;
    if (tag === 'li' || tag === 'vt' || tag === 'lpwstr' || tag === 'i4' || tag === 'filetime' || tag === 'bool') continue;
    const v = unescapeXml(raw).trim();
    if (!v) continue;
    const key = `${group}:${tag}`;
    if (!out[key]) out[key] = v;
  }
  // XMP attributes on rdf:Description (e.g. xmp:CreatorTool="Adobe ...")
  const attrRe = /\b(xmp|dc|pdf|photoshop|tiff|exif|xmpMM|pdfx):([A-Za-z0-9_-]+)="([^"]+)"/g;
  while ((m = attrRe.exec(xml))) {
    const [, , tag, raw] = m;
    const v = unescapeXml(raw).trim();
    if (v && !out[`${group}:${tag}`]) out[`${group}:${tag}`] = v;
  }
  return out;
}

// ============================================================================
// 1. PDF Engine (MuPDF WASM)
// ============================================================================

/** Decode a PDF date string `D:YYYYMMDDHHmmSSOHH'mm'` to readable ISO-like format. */
export function formatPdfDate(raw: string): string {
  const m = /^D:(\d{4})(\d{2})?(\d{2})?(\d{2})?(\d{2})?(\d{2})?(.*)$/.exec(raw.trim());
  if (!m) return raw.trim();
  const [, y, mo = '01', d = '01', hh = '00', mm = '00', ss = '00', tz = ''] = m;
  const cleanTz = tz.replace(/'/g, ':').replace(/:$/, '');
  return `${y}-${mo}-${d} ${hh}:${mm}:${ss}${cleanTz}`;
}

function openMuPdf(bytes: Uint8Array, mupdfMod: any): any {
  if (!bytes.length) throw new Error('The file is empty (0 bytes).');
  let doc: any;
  try { doc = mupdfMod.Document.openDocument(bytes, 'application/pdf'); }
  catch (e: any) { throw new Error(`Could not open PDF (${e?.message || e}).`); }
  const pdfDoc = doc.asPDF();
  if (!pdfDoc) throw new Error('This file is not a valid PDF document.');
  if (pdfDoc.needsPassword()) {
    throw new Error('This PDF is password-protected. Unlock it first with the Unlock PDF tool before stripping metadata.');
  }
  return pdfDoc;
}

const hasPdfObj = (o: any): boolean => Boolean(o && !o.isNull?.());

/** Inspect PDF `/Info`, `/Root /Metadata` (XMP), `/PieceInfo`, and page metadata via MuPDF WASM. */
export function inspectPdfWithMuPdf(bytes: Uint8Array, mupdfMod: any): { tags: Tags; advisories: string[] } {
  const pdfDoc = openMuPdf(bytes, mupdfMod);
  const tags: Tags = {};
  const advisories: string[] = [];

  tags['PDF:PageCount'] = pdfDoc.countPages();
  const trailer = pdfDoc.getTrailer();

  const infoObj = trailer?.get?.('Info');
  if (hasPdfObj(infoObj) && infoObj.isDictionary()) {
    infoObj.forEach((v: any, k: string) => {
      if (!hasPdfObj(v)) return;
      let text = '';
      try {
        text = v.isString?.() ? v.asString() : v.asName?.() || String(v.toString?.() ?? '');
      } catch { text = ''; }
      text = text.trim();
      if (!text) return;
      if (/Date$/i.test(k) && text.startsWith('D:')) text = formatPdfDate(text);
      tags[`PDF:${k}`] = text;
    });
  }

  const root = trailer?.get?.('Root');
  if (hasPdfObj(root) && root.isDictionary()) {
    const meta = root.get('Metadata');
    if (hasPdfObj(meta) && meta.isStream?.()) {
      try {
        const xml = utf8Dec.decode(meta.readStream().asUint8Array());
        const xmpTags = extractXmlPairs(xml, 'XMP');
        Object.assign(tags, xmpTags);
        if (Object.keys(xmpTags).length === 0 && xml.trim().length > 0) {
          tags['XMP:MetadataStream'] = `${xml.length} bytes`;
        }
      } catch {
        tags['XMP:MetadataStream'] = 'Present';
      }
    }
    if (hasPdfObj(root.get('PieceInfo'))) tags['PDF:PieceInfo'] = 'Present (application private data)';
  }

  let pageMetaCount = 0;
  const pageCount = pdfDoc.countPages();
  for (let i = 0; i < pageCount; i++) {
    const p = pdfDoc.findPage(i);
    if (!hasPdfObj(p)) continue;
    if (hasPdfObj(p.get('Metadata')) || hasPdfObj(p.get('PieceInfo'))) pageMetaCount++;
  }
  if (pageMetaCount > 0) {
    tags['PDF:PageMetadata'] = `Present on ${pageMetaCount} page${pageMetaCount === 1 ? '' : 's'}`;
  }

  // Check for annotations / comments (advisory only — we do not delete visible annotations or forms)
  let annotCount = 0;
  for (let i = 0; i < Math.min(pageCount, 50); i++) {
    const p = pdfDoc.findPage(i);
    const annots = p?.get?.('Annots');
    if (hasPdfObj(annots) && annots.isArray?.() && annots.length > 0) annotCount += annots.length;
  }
  if (annotCount > 0) {
    advisories.push(`This PDF contains ${annotCount} annotation/form object${annotCount === 1 ? '' : 's'}. Visible annotations are preserved so content is not lost; check them if they include review notes.`);
  }

  return { tags, advisories };
}

/** Thoroughly scrub PDF `/Info`, `/ID`, `/Root /Metadata` (XMP), `/PieceInfo`, and embedded object XMP via MuPDF WASM. */
export function stripPdfWithMuPdf(bytes: Uint8Array, mupdfMod: any): Uint8Array {
  const pdfDoc = openMuPdf(bytes, mupdfMod);
  const trailer = pdfDoc.getTrailer();

  const infoObj = trailer?.get?.('Info');
  if (hasPdfObj(infoObj) && infoObj.isDictionary()) {
    const keys: string[] = [];
    infoObj.forEach((_: any, k: string) => keys.push(k));
    for (const k of keys) infoObj.delete(k);
  }
  trailer?.delete?.('Info');
  trailer?.delete?.('ID');

  const root = trailer?.get?.('Root');
  if (hasPdfObj(root) && root.isDictionary()) {
    root.delete('Metadata');
    root.delete('PieceInfo');
  }

  const pageCount = pdfDoc.countPages();
  for (let i = 0; i < pageCount; i++) {
    const p = pdfDoc.findPage(i);
    if (!hasPdfObj(p)) continue;
    p.delete('Metadata');
    p.delete('PieceInfo');
  }

  // Scrub `/Metadata` and `/PieceInfo` on any indirect dictionary (e.g. embedded XObject images with XMP)
  try {
    const objCount = pdfDoc.countObjects?.() ?? 0;
    for (let num = 1; num < objCount; num++) {
      const obj = pdfDoc.loadObject(num);
      if (hasPdfObj(obj) && obj.isDictionary?.()) {
        if (hasPdfObj(obj.get('Metadata'))) obj.delete('Metadata');
        if (hasPdfObj(obj.get('PieceInfo'))) obj.delete('PieceInfo');
      }
    }
  } catch { /* non-fatal if PDF has unusual xref entries */ }

  const out = pdfDoc.saveToBuffer('garbage=4,clean,compress').asUint8Array();
  return new Uint8Array(out);
}

// ============================================================================
// 2. Office OOXML Engine (DOCX / XLSX / PPTX) via fflate
// ============================================================================

const EMPTY_CORE_XML =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
  + '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" '
  + 'xmlns:dc="http://purl.org/dc/elements/1.1/" '
  + 'xmlns:dcterms="http://purl.org/dc/terms/" '
  + 'xmlns:dcmitype="http://purl.org/dc/dcmitype/" '
  + 'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"/>';

const EMPTY_APP_XML =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
  + '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"/>';

const EPOCH_ZIP_DATE = new Date(Date.UTC(1980, 0, 1, 0, 0, 0));

const OOXML_APP_LABELS: Record<string, string> = {
  Application: 'Application', AppVersion: 'AppVersion', Company: 'Company', Manager: 'Manager',
  Template: 'Template', TotalTime: 'TotalEditingMinutes', HyperlinkBase: 'HyperlinkBase',
};

export function inspectOoxml(bytes: Uint8Array): { tags: Tags; advisories: string[] } {
  let entries: Record<string, Uint8Array>;
  try { entries = unzipSync(bytes); }
  catch (e: any) { throw new Error(`Could not read Office archive (${e?.message || e}).`); }

  const tags: Tags = {};
  const advisories: string[] = [];

  if (entries['docProps/core.xml']) {
    const xml = utf8Dec.decode(entries['docProps/core.xml']);
    Object.assign(tags, extractXmlPairs(xml, 'Office'));
  }
  if (entries['docProps/app.xml']) {
    const xml = utf8Dec.decode(entries['docProps/app.xml']);
    const appPairs = extractXmlPairs(xml, 'OfficeApp');
    for (const [k, v] of Object.entries(appPairs)) {
      const tag = k.slice('OfficeApp:'.length);
      if (tag in OOXML_APP_LABELS) tags[`Office:${OOXML_APP_LABELS[tag]}`] = v;
    }
  }
  if (entries['docProps/custom.xml']) {
    const xml = utf8Dec.decode(entries['docProps/custom.xml']);
    const propRe = /<property\b[^>]*\bname="([^"]+)"[^>]*>([\s\S]*?)<\/property>/g;
    let m: RegExpExecArray | null;
    let found = 0;
    while ((m = propRe.exec(xml))) {
      const name = unescapeXml(m[1]).trim();
      const valMatch = />([^<]+)</.exec(m[2]);
      const val = valMatch ? unescapeXml(valMatch[1]).trim() : '';
      if (name) { tags[`OfficeCustom:${name}`] = val || '(present)'; found++; }
    }
    if (!found) tags['OfficeCustom:CustomProperties'] = 'Present';
  }

  for (const k of Object.keys(entries)) {
    if (/^docProps\/thumbnail\./i.test(k)) {
      tags['Office:ThumbnailImage'] = `${k} (${entries[k].length} bytes)`;
    }
  }

  // Advisory checks for review comments / tracked changes inside document content
  const keys = Object.keys(entries);
  if (keys.some((k) => /^(word\/comments|xl\/comments|ppt\/comments)/i.test(k))) {
    advisories.push('This Office file contains document comments. Comments live inside the document body and are left intact — delete or resolve them in Word/Excel/PowerPoint if private.');
  }
  if (entries['word/document.xml']) {
    const docXml = utf8Dec.decode(entries['word/document.xml']);
    if (/<w:(?:ins|del)\b/.test(docXml)) {
      advisories.push('Tracked changes (revisions) were detected in word/document.xml. Accept or reject changes in Word/LibreOffice before sharing.');
    }
  }

  return { tags, advisories };
}

export function stripOoxml(bytes: Uint8Array): Uint8Array {
  let entries: Record<string, Uint8Array>;
  try { entries = unzipSync(bytes); }
  catch (e: any) { throw new Error(`Could not read Office archive (${e?.message || e}).`); }

  const out: Zippable = {};
  const removedParts = new Set<string>();

  for (const [k, v] of Object.entries(entries)) {
    if (/^docProps\/custom\.xml$/i.test(k) || /^docProps\/thumbnail\./i.test(k)) {
      removedParts.add(k.toLowerCase());
      continue;
    }
    if (/^docProps\/core\.xml$/i.test(k)) {
      out[k] = [utf8Enc.encode(EMPTY_CORE_XML), { mtime: EPOCH_ZIP_DATE }];
    } else if (/^docProps\/app\.xml$/i.test(k)) {
      out[k] = [utf8Enc.encode(EMPTY_APP_XML), { mtime: EPOCH_ZIP_DATE }];
    } else {
      out[k] = [v, { mtime: EPOCH_ZIP_DATE }];
    }
  }

  // Remove dangling Content_Types overrides & _rels/.rels relationships for removed parts
  if (removedParts.size > 0) {
    if (entries['[Content_Types].xml']) {
      let ct = utf8Dec.decode(entries['[Content_Types].xml']);
      for (const part of removedParts) {
        const escaped = part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        ct = ct.replace(new RegExp(`<Override\\b[^>]*PartName="/?${escaped}"[^>]*/>`, 'gi'), '');
      }
      out['[Content_Types].xml'] = [utf8Enc.encode(ct), { mtime: EPOCH_ZIP_DATE }];
    }
    if (entries['_rels/.rels']) {
      let rels = utf8Dec.decode(entries['_rels/.rels']);
      for (const part of removedParts) {
        const escaped = part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        rels = rels.replace(new RegExp(`<Relationship\\b[^>]*Target="/?${escaped}"[^>]*/>`, 'gi'), '');
      }
      out['_rels/.rels'] = [utf8Enc.encode(rels), { mtime: EPOCH_ZIP_DATE }];
    }
  }

  return zipSync(out, { level: 6 });
}

// ============================================================================
// 3. OpenDocument Engine (ODT / ODS / ODP) via fflate
// ============================================================================

const EMPTY_ODF_META_XML =
  '<?xml version="1.0" encoding="UTF-8"?>'
  + '<office:document-meta xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" office:version="1.2">'
  + '<office:meta/>'
  + '</office:document-meta>';

export function inspectOdf(bytes: Uint8Array): { tags: Tags; advisories: string[] } {
  let entries: Record<string, Uint8Array>;
  try { entries = unzipSync(bytes); }
  catch (e: any) { throw new Error(`Could not read OpenDocument archive (${e?.message || e}).`); }

  const tags: Tags = {};
  const advisories: string[] = [];

  if (entries['meta.xml']) {
    const xml = utf8Dec.decode(entries['meta.xml']);
    Object.assign(tags, extractXmlPairs(xml, 'ODF'));
    const udRe = /<meta:user-defined\b[^>]*meta:name="([^"]+)"[^>]*>([^<]*)<\/meta:user-defined>/g;
    let m: RegExpExecArray | null;
    while ((m = udRe.exec(xml))) {
      const name = unescapeXml(m[1]).trim(), val = unescapeXml(m[2]).trim();
      if (name && val) tags[`ODFCustom:${name}`] = val;
    }
  }
  for (const k of Object.keys(entries)) {
    if (/^Thumbnails\/.+/i.test(k)) {
      tags['ODF:ThumbnailImage'] = `${k} (${entries[k].length} bytes)`;
    }
  }
  if (entries['content.xml']) {
    const cxml = utf8Dec.decode(entries['content.xml']);
    if (/<office:annotation\b/.test(cxml)) {
      advisories.push('This OpenDocument file contains comments (office:annotation) in its body. Remove them in LibreOffice if private.');
    }
  }
  return { tags, advisories };
}

export function stripOdf(bytes: Uint8Array): Uint8Array {
  let entries: Record<string, Uint8Array>;
  try { entries = unzipSync(bytes); }
  catch (e: any) { throw new Error(`Could not read OpenDocument archive (${e?.message || e}).`); }

  const out: Zippable = {};
  // Per ODF 1.2 spec, `mimetype` MUST be the first entry and stored uncompressed (level: 0)
  if (entries['mimetype']) {
    out['mimetype'] = [entries['mimetype'], { level: 0, mtime: EPOCH_ZIP_DATE }];
  }

  for (const [k, v] of Object.entries(entries)) {
    if (k === 'mimetype') continue;
    if (/^Thumbnails\//i.test(k)) continue;
    if (k === 'meta.xml') {
      out[k] = [utf8Enc.encode(EMPTY_ODF_META_XML), { level: 6, mtime: EPOCH_ZIP_DATE }];
    } else if (k === 'META-INF/manifest.xml') {
      const mf = utf8Dec.decode(v).replace(/<manifest:file-entry\b[^>]*manifest:full-path="Thumbnails\/[^"]*"[^>]*\/>/gi, '');
      out[k] = [utf8Enc.encode(mf), { level: 6, mtime: EPOCH_ZIP_DATE }];
    } else {
      out[k] = [v, { level: 6, mtime: EPOCH_ZIP_DATE }];
    }
  }

  return zipSync(out);
}

// ============================================================================
// 4. Lossless MP3 Engine (ID3v2.2/2.3/2.4 + ID3v1/1.1/TAG+ + APEv1/v2)
// ============================================================================

const ID3_FRAME_NAMES: Record<string, string> = {
  TIT2: 'Title', TT2: 'Title', TPE1: 'Artist', TP1: 'Artist', TPE2: 'AlbumArtist', TP2: 'AlbumArtist',
  TALB: 'Album', TAL: 'Album', TCON: 'Genre', TCO: 'Genre', TYER: 'Year', TYE: 'Year', TDRC: 'RecordingDate',
  TRCK: 'Track', TRK: 'Track', TENC: 'EncodedBy', TEN: 'EncodedBy', TSSE: 'EncoderSettings', TSS: 'EncoderSettings',
  TCOP: 'Copyright', TCR: 'Copyright', TCOM: 'Composer', TCM: 'Composer', TPUB: 'Publisher', TPB: 'Publisher',
  TPE3: 'Conductor', TEXT: 'Lyricist', COMM: 'Comment', COM: 'Comment', USLT: 'Lyrics',
  APIC: 'Picture', PIC: 'Picture', PRIV: 'PrivateData', WXXX: 'UserURL', WOAR: 'ArtistURL',
};

function decodeId3Text(enc: number, data: Uint8Array): string {
  // Trim trailing null terminators
  let end = data.length;
  if (enc === 1 || enc === 2) {
    while (end >= 2 && data[end - 1] === 0 && data[end - 2] === 0) end -= 2;
  } else {
    while (end >= 1 && data[end - 1] === 0) end -= 1;
  }
  const slice = data.subarray(0, end);
  if (enc === 0) return latin1Dec.decode(slice).replace(/\0+/g, ' ').trim();
  if (enc === 3) return utf8Dec.decode(slice).replace(/\0+/g, ' ').trim();
  if (enc === 1) {
    if (slice.length >= 2 && slice[0] === 0xff && slice[1] === 0xfe) {
      return new TextDecoder('utf-16le').decode(slice.subarray(2)).replace(/\0+/g, ' ').trim();
    }
    if (slice.length >= 2 && slice[0] === 0xfe && slice[1] === 0xff) {
      return new TextDecoder('utf-16be').decode(slice.subarray(2)).replace(/\0+/g, ' ').trim();
    }
    return new TextDecoder('utf-16le').decode(slice).replace(/\0+/g, ' ').trim();
  }
  if (enc === 2) return new TextDecoder('utf-16be').decode(slice).replace(/\0+/g, ' ').trim();
  return utf8Dec.decode(slice).replace(/\0+/g, ' ').trim();
}

function readSyncsafe32(b: Uint8Array, o: number): number {
  return ((b[o] & 0x7f) << 21) | ((b[o + 1] & 0x7f) << 14) | ((b[o + 2] & 0x7f) << 7) | (b[o + 3] & 0x7f);
}

/** Find leading ID3v2 end offset and trailing ID3v1 / TAG+ / APEv2 start offset. */
function findMp3Bounds(bytes: Uint8Array): { audioStart: number; audioEnd: number } {
  let start = 0;
  while (start + 10 <= bytes.length && ascii(bytes, start, 3) === 'ID3') {
    const ver = bytes[start + 3];
    if (ver < 2 || ver > 4 || bytes[start + 4] === 0xff) break;
    if ((bytes[start + 6] | bytes[start + 7] | bytes[start + 8] | bytes[start + 9]) & 0x80) break;
    const size = readSyncsafe32(bytes, start + 6);
    const hasFooter = (bytes[start + 5] & 0x10) !== 0;
    const next = start + 10 + size + (hasFooter ? 10 : 0);
    if (next > bytes.length) break;
    start = next;
  }

  let end = bytes.length;
  // Iteratively peel trailing ID3v1, TAG+ (Extended ID3v1), and APEv2 tags in any order
  let changed = true;
  while (changed) {
    changed = false;
    if (end - start >= 128 && ascii(bytes, end - 128, 3) === 'TAG') {
      end -= 128;
      changed = true;
      if (end - start >= 227 && ascii(bytes, end - 227, 4) === 'TAG+') {
        end -= 227;
      }
    }
    if (end - start >= 32 && ascii(bytes, end - 32, 8) === 'APETAGEX') {
      const apeSize = u32le(bytes, end - 20); // size including 32-byte footer, excluding optional 32-byte header
      const flags = u32le(bytes, end - 12);
      const hasHeader = (flags & 0x80000000) !== 0;
      const total = apeSize + (hasHeader ? 32 : 0);
      if (total >= 32 && total <= end - start) {
        end -= total;
        changed = true;
      }
    }
  }
  return { audioStart: start, audioEnd: end };
}

export function inspectMp3(bytes: Uint8Array): { tags: Tags; advisories: string[] } {
  const tags: Tags = {};
  const { audioStart, audioEnd } = findMp3Bounds(bytes);

  // Parse leading ID3v2 tags
  let off = 0;
  while (off + 10 <= audioStart && ascii(bytes, off, 3) === 'ID3') {
    const ver = bytes[off + 3];
    const flags = bytes[off + 5];
    const tagSize = readSyncsafe32(bytes, off + 6);
    const tagEnd = Math.min(off + 10 + tagSize, audioStart);
    let pos = off + 10;
    // Skip extended header if present (v2.3 / v2.4)
    if ((flags & 0x40) && pos + 4 <= tagEnd) {
      const extSize = ver === 4 ? readSyncsafe32(bytes, pos) : u32be(bytes, pos) + 4;
      pos += Math.max(4, extSize);
    }

    while (pos < tagEnd) {
      if (bytes[pos] === 0) break; // padding
      if (ver === 2) {
        if (pos + 6 > tagEnd) break;
        const fid = ascii(bytes, pos, 3);
        const fsize = (bytes[pos + 3] << 16) | (bytes[pos + 4] << 8) | bytes[pos + 5];
        pos += 6;
        if (fsize <= 0 || pos + fsize > tagEnd) break;
        const body = bytes.subarray(pos, pos + fsize);
        const label = ID3_FRAME_NAMES[fid] || fid;
        if (fid === 'PIC') tags['ID3:Picture'] = `Embedded cover art (${fsize} bytes)`;
        else if (fid.startsWith('T') && body.length > 1) {
          const val = decodeId3Text(body[0], body.subarray(1));
          if (val) tags[`ID3:${label}`] = val;
        } else if (fid === 'COM' && body.length > 4) {
          const val = decodeId3Text(body[0], body.subarray(4));
          if (val) tags['ID3:Comment'] = val;
        }
        pos += fsize;
      } else {
        if (pos + 10 > tagEnd) break;
        const fid = ascii(bytes, pos, 4);
        if (!/^[A-Z0-9]{4}$/.test(fid)) break;
        const fsize = ver === 4 ? readSyncsafe32(bytes, pos + 4) : u32be(bytes, pos + 4);
        pos += 10;
        if (fsize <= 0 || pos + fsize > tagEnd) break;
        const body = bytes.subarray(pos, pos + fsize);
        const label = ID3_FRAME_NAMES[fid] || fid;
        if (fid === 'APIC') {
          tags['ID3:Picture'] = `Embedded cover art (${fsize} bytes)`;
        } else if (fid === 'PRIV') {
          const nul = body.indexOf(0);
          const owner = nul > 0 ? latin1Dec.decode(body.subarray(0, nul)) : 'Binary';
          tags[`ID3:PrivateData`] = `${owner} (${fsize} bytes)`;
        } else if (fid === 'TXXX' && body.length > 1) {
          const enc = body[0];
          const text = decodeId3Text(enc, body.subarray(1));
          if (text) tags[`ID3:UserDefinedText`] = text;
        } else if (fid === 'COMM' && body.length > 4) {
          const enc = body[0];
          const rest = body.subarray(4);
          // Skip short description up to null terminator
          let idx = -1;
          if (enc === 1 || enc === 2) {
            for (let i = 0; i + 1 < rest.length; i += 2) {
              if (rest[i] === 0 && rest[i + 1] === 0) { idx = i + 2; break; }
            }
          } else {
            const z = rest.indexOf(0);
            if (z >= 0) idx = z + 1;
          }
          const val = decodeId3Text(enc, idx >= 0 ? rest.subarray(idx) : rest);
          if (val) tags['ID3:Comment'] = val;
        } else if (fid.startsWith('T') && body.length > 1) {
          const val = decodeId3Text(body[0], body.subarray(1));
          if (val) tags[`ID3:${label}`] = val;
        } else if (fid.startsWith('W')) {
          const val = latin1Dec.decode(body).replace(/\0+/g, ' ').trim();
          if (val) tags[`ID3:${label}`] = val;
        }
        pos += fsize;
      }
    }
    const hasFooter = (flags & 0x10) !== 0;
    off = off + 10 + tagSize + (hasFooter ? 10 : 0);
  }

  // Parse trailing ID3v1 / APEv2 in bytes[audioEnd..]
  let tailEnd = bytes.length;
  if (tailEnd - audioEnd >= 128 && ascii(bytes, tailEnd - 128, 3) === 'TAG') {
    const base = tailEnd - 128;
    const readStr = (o: number, l: number) => latin1Dec.decode(bytes.subarray(base + o, base + o + l)).replace(/\0+$/g, '').trim();
    const title = readStr(3, 30), artist = readStr(33, 30), album = readStr(63, 30), year = readStr(93, 4), comment = readStr(97, 28);
    if (title && !tags['ID3:Title']) tags['ID3v1:Title'] = title;
    if (artist && !tags['ID3:Artist']) tags['ID3v1:Artist'] = artist;
    if (album && !tags['ID3:Album']) tags['ID3v1:Album'] = album;
    if (year && !tags['ID3:Year']) tags['ID3v1:Year'] = year;
    if (comment && !tags['ID3:Comment']) tags['ID3v1:Comment'] = comment;
    tailEnd -= 128;
    if (tailEnd - audioEnd >= 227 && ascii(bytes, tailEnd - 227, 4) === 'TAG+') tailEnd -= 227;
  }
  if (tailEnd - audioEnd >= 32 && ascii(bytes, tailEnd - 32, 8) === 'APETAGEX') {
    const apeSize = u32le(bytes, tailEnd - 20);
    const itemCount = u32le(bytes, tailEnd - 16);
    let pos = tailEnd - apeSize;
    for (let i = 0; i < itemCount && pos + 9 < tailEnd - 32; i++) {
      const valLen = u32le(bytes, pos);
      pos += 8;
      let nul = pos;
      while (nul < tailEnd - 32 && bytes[nul] !== 0) nul++;
      const key = ascii(bytes, pos, nul - pos);
      pos = nul + 1;
      if (pos + valLen <= tailEnd - 32 && key) {
        tags[`APE:${key}`] = utf8Dec.decode(bytes.subarray(pos, pos + valLen)).replace(/\0+/g, ', ').trim();
      }
      pos += valLen;
    }
  }

  return { tags, advisories: [] };
}

export function stripMp3(bytes: Uint8Array): Uint8Array {
  if (!bytes.length) throw new Error('The file is empty (0 bytes).');
  const { audioStart, audioEnd } = findMp3Bounds(bytes);
  if (audioEnd <= audioStart) throw new Error('This MP3 contains no audio frames after its metadata tags.');
  return bytes.slice(audioStart, audioEnd);
}

// ============================================================================
// 5. Lossless WAV Engine (RIFF WAVE chunk filter)
// ============================================================================

const RIFF_INFO_NAMES: Record<string, string> = {
  INAM: 'Title', IART: 'Artist', IPRD: 'Album', ICMT: 'Comment', ISFT: 'Software',
  ICRD: 'DateCreated', ICOP: 'Copyright', IGNR: 'Genre', IENG: 'Engineer',
  ITCH: 'Technician', ISRC: 'Source', ISBJ: 'Subject', IKEY: 'Keywords', ITRK: 'Track',
};

const WAV_STRIP_CHUNKS = new Set(['id3 ', 'ID3 ', 'bext', '_PMX', 'iXML', 'axml', 'DISP']);

export function inspectWav(bytes: Uint8Array): { tags: Tags; advisories: string[] } {
  if (bytes.length < 12 || ascii(bytes, 0, 4) !== 'RIFF' || ascii(bytes, 8, 4) !== 'WAVE') {
    throw new Error('Not a valid RIFF WAVE file.');
  }
  const tags: Tags = {};
  let off = 12;
  while (off + 8 <= bytes.length) {
    const id = ascii(bytes, off, 4);
    const size = u32le(bytes, off + 4);
    const dataStart = off + 8;
    const dataEnd = Math.min(dataStart + size, bytes.length);

    if (id === 'fmt ' && size >= 16 && dataEnd - dataStart >= 16) {
      tags['RIFF:NumChannels'] = bytes[dataStart + 2] | (bytes[dataStart + 3] << 8);
      tags['RIFF:SampleRate'] = u32le(bytes, dataStart + 4);
      tags['RIFF:BitsPerSample'] = bytes[dataStart + 14] | (bytes[dataStart + 15] << 8);
    } else if (id === 'LIST' && size >= 4 && dataStart + 4 <= dataEnd) {
      const listType = ascii(bytes, dataStart, 4);
      if (listType === 'INFO' || listType === 'exif') {
        let p = dataStart + 4;
        while (p + 8 <= dataEnd) {
          const subId = ascii(bytes, p, 4);
          const subSize = u32le(bytes, p + 4);
          const subEnd = Math.min(p + 8 + subSize, dataEnd);
          const val = utf8Dec.decode(bytes.subarray(p + 8, subEnd)).replace(/\0+$/g, '').trim();
          if (val) tags[`RIFF:${RIFF_INFO_NAMES[subId] || subId}`] = val;
          p = p + 8 + subSize + (subSize & 1);
        }
      }
    } else if ((id === 'id3 ' || id === 'ID3 ') && size >= 10) {
      const sub = inspectMp3(bytes.subarray(dataStart, dataEnd));
      Object.assign(tags, sub.tags);
    } else if (id === 'bext' && size >= 348) {
      const desc = latin1Dec.decode(bytes.subarray(dataStart, dataStart + 256)).replace(/\0+$/g, '').trim();
      const orig = latin1Dec.decode(bytes.subarray(dataStart + 256, dataStart + 288)).replace(/\0+$/g, '').trim();
      const oref = latin1Dec.decode(bytes.subarray(dataStart + 288, dataStart + 320)).replace(/\0+$/g, '').trim();
      const date = latin1Dec.decode(bytes.subarray(dataStart + 320, dataStart + 330)).replace(/\0+$/g, '').trim();
      if (desc) tags['BWF:Description'] = desc;
      if (orig) tags['BWF:Originator'] = orig;
      if (oref) tags['BWF:OriginatorReference'] = oref;
      if (date) tags['BWF:OriginationDate'] = date;
    } else if (id === '_PMX' || id === 'iXML' || id === 'axml') {
      const xml = utf8Dec.decode(bytes.subarray(dataStart, dataEnd));
      const pairs = extractXmlPairs(xml, id === '_PMX' ? 'XMP' : id);
      if (Object.keys(pairs).length) Object.assign(tags, pairs);
      else tags[`RIFF:${id}`] = `Embedded XML metadata (${size} bytes)`;
    } else if (id === 'DISP' && size > 4) {
      const text = latin1Dec.decode(bytes.subarray(dataStart + 4, dataEnd)).replace(/\0+$/g, '').trim();
      if (text) tags['RIFF:DisplayTitle'] = text;
    }

    off = dataStart + size + (size & 1);
  }
  return { tags, advisories: [] };
}

export function stripWav(bytes: Uint8Array): Uint8Array {
  if (bytes.length < 12 || ascii(bytes, 0, 4) !== 'RIFF' || ascii(bytes, 8, 4) !== 'WAVE') {
    throw new Error('Not a valid RIFF WAVE file.');
  }
  const kept: Uint8Array[] = [];
  let totalChunks = 0;
  let off = 12;

  while (off + 8 <= bytes.length) {
    const id = ascii(bytes, off, 4);
    const size = u32le(bytes, off + 4);
    const chunkTotal = 8 + size + (size & 1);
    const end = Math.min(off + chunkTotal, bytes.length);

    let drop = WAV_STRIP_CHUNKS.has(id);
    if (id === 'LIST' && size >= 4 && off + 12 <= bytes.length) {
      const listType = ascii(bytes, off + 8, 4);
      if (listType === 'INFO' || listType === 'exif') drop = true;
    }
    if (!drop) {
      const slice = bytes.subarray(off, end);
      kept.push(slice);
      totalChunks += slice.length;
    }
    off += chunkTotal;
  }

  const out = new Uint8Array(12 + totalChunks);
  out.set(bytes.subarray(0, 12), 0);
  w32le(out, 4, 4 + totalChunks);
  let pos = 12;
  for (const chunk of kept) { out.set(chunk, pos); pos += chunk.length; }
  return out;
}

// ============================================================================
// 6. Lossless FLAC Engine (RFC 9639 metadata block filter)
// ============================================================================

export function inspectFlac(bytes: Uint8Array): { tags: Tags; advisories: string[] } {
  if (bytes.length < 8 || ascii(bytes, 0, 4) !== 'fLaC') {
    throw new Error('Not a valid FLAC file.');
  }
  const tags: Tags = {};
  let off = 4;
  let isLast = false;

  while (!isLast && off + 4 <= bytes.length) {
    const header = bytes[off];
    isLast = (header & 0x80) !== 0;
    const type = header & 0x7f;
    const len = (bytes[off + 1] << 16) | (bytes[off + 2] << 8) | bytes[off + 3];
    const start = off + 4;
    const end = start + len;
    if (end > bytes.length) throw new Error('Truncated FLAC metadata block.');

    if (type === 0 && len >= 18) {
      const sr = (bytes[start + 10] << 12) | (bytes[start + 11] << 4) | (bytes[start + 12] >>> 4);
      const ch = ((bytes[start + 12] >>> 1) & 0x07) + 1;
      const bps = (((bytes[start + 12] & 1) << 4) | (bytes[start + 13] >>> 4)) + 1;
      tags['FLAC:SampleRate'] = sr;
      tags['FLAC:Channels'] = ch;
      tags['FLAC:BitsPerSample'] = bps;
    } else if (type === 4 && len >= 8) {
      // VORBIS_COMMENT: vendor_length (u32le), vendor, user_comment_list_length (u32le), [len (u32le), KEY=VAL]...
      let p = start;
      const vLen = u32le(bytes, p); p += 4;
      if (p + vLen <= end) {
        const vendor = utf8Dec.decode(bytes.subarray(p, p + vLen)).trim();
        if (vendor) tags['Vorbis:Vendor'] = vendor;
        p += vLen;
      }
      if (p + 4 <= end) {
        const count = u32le(bytes, p); p += 4;
        for (let i = 0; i < count && p + 4 <= end; i++) {
          const cLen = u32le(bytes, p); p += 4;
          if (p + cLen > end) break;
          const entry = utf8Dec.decode(bytes.subarray(p, p + cLen));
          p += cLen;
          const eq = entry.indexOf('=');
          if (eq > 0) {
            const rawKey = entry.slice(0, eq).trim();
            const niceKey = rawKey.charAt(0).toUpperCase() + rawKey.slice(1).toLowerCase();
            const val = entry.slice(eq + 1).trim();
            if (val) tags[`Vorbis:${niceKey}`] = val;
          }
        }
      }
    } else if (type === 6) {
      tags['FLAC:Picture'] = `Embedded cover art (${len} bytes)`;
    } else if (type === 2 && len >= 4) {
      tags['FLAC:Application'] = `${ascii(bytes, start, 4)} (${len} bytes)`;
    }

    off = end;
  }
  return { tags, advisories: [] };
}

export function stripFlac(bytes: Uint8Array): Uint8Array {
  if (bytes.length < 8 || ascii(bytes, 0, 4) !== 'fLaC') {
    throw new Error('Not a valid FLAC file.');
  }
  const keptBlocks: { type: number; body: Uint8Array }[] = [];
  let off = 4;
  let isLast = false;

  while (!isLast && off + 4 <= bytes.length) {
    const header = bytes[off];
    isLast = (header & 0x80) !== 0;
    const type = header & 0x7f;
    const len = (bytes[off + 1] << 16) | (bytes[off + 2] << 8) | bytes[off + 3];
    const start = off + 4;
    const end = start + len;
    if (end > bytes.length) throw new Error('Truncated FLAC metadata block.');

    // Drop VORBIS_COMMENT (4), PICTURE (6), APPLICATION (2); keep STREAMINFO (0), PADDING (1), SEEKTABLE (3), CUESHEET (5)
    if (type !== 4 && type !== 6 && type !== 2) {
      keptBlocks.push({ type, body: bytes.subarray(start, end) });
    }
    off = end;
  }

  if (keptBlocks.length === 0 || keptBlocks[0].type !== 0) {
    throw new Error('FLAC file is missing its mandatory STREAMINFO block.');
  }

  const audioFrames = bytes.subarray(off);
  const totalLen = 4 + keptBlocks.reduce((s, b) => s + 4 + b.body.length, 0) + audioFrames.length;
  const out = new Uint8Array(totalLen);
  out.set([0x66, 0x4c, 0x61, 0x43], 0); // "fLaC"
  let pos = 4;
  keptBlocks.forEach((blk, idx) => {
    const lastBit = idx === keptBlocks.length - 1 ? 0x80 : 0;
    const len = blk.body.length;
    out[pos] = lastBit | (blk.type & 0x7f);
    out[pos + 1] = (len >>> 16) & 0xff;
    out[pos + 2] = (len >>> 8) & 0xff;
    out[pos + 3] = len & 0xff;
    out.set(blk.body, pos + 4);
    pos += 4 + len;
  });
  out.set(audioFrames, pos);
  return out;
}

// ============================================================================
// High-level filename & batch ZIP helper
// ============================================================================

export function cleanFileName(name: string, fallbackExt: string): string {
  const dot = name.lastIndexOf('.');
  if (dot > 0 && dot < name.length - 1) {
    return `${name.slice(0, dot)}-clean${name.slice(dot)}`;
  }
  return `${name || 'file'}-clean.${fallbackExt}`;
}

export function packCleanZip(files: Array<{ name: string; bytes: Uint8Array }>): Uint8Array {
  const entries: Zippable = {};
  const used = new Map<string, number>();
  for (const f of files) {
    let name = f.name;
    const count = used.get(name) ?? 0;
    if (count > 0) {
      const dot = name.lastIndexOf('.');
      name = dot > 0 ? `${name.slice(0, dot)}-${count + 1}${name.slice(dot)}` : `${name}-${count + 1}`;
    }
    used.set(f.name, count + 1);
    entries[name] = [f.bytes, { mtime: EPOCH_ZIP_DATE }];
  }
  return zipSync(entries, { level: 6 });
}
