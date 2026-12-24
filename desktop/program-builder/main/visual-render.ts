// Pure offline 1920x1080 HTML/SVG visual generators & ASS live countdown subtitle builder
// for Program Builder Desktop's Audio->Visual, Photo Tribute, Title Curtain, Countdown & Combine builders.
// Zero external network assets — renders crisp vector/typography art via Electron's offscreen window.
import { escText } from '../../../src/lib/richtext';
import type {
  ConcertVisualTheme,
  CountdownConfig,
  CurtainCardConfig,
  SceneryPresetId,
  VisualizerStyleId,
} from '../../../src/lib/program';

export interface VisualThemePalette {
  bg: string;
  bgSolid: string;
  panel: string;
  ink: string;
  muted: string;
  accent: string;
  border: string;
  assPrimary: string; // &H00BBGGRR
  assOutline: string;
}

export function visualPalette(theme: ConcertVisualTheme | string | undefined): VisualThemePalette {
  switch (theme) {
    case 'navy':
      return {
        bg: 'radial-gradient(circle at 50% 30%, #1f3962 0%, #10203a 65%, #091324 100%)',
        bgSolid: '#10203a',
        panel: 'rgba(255,250,238,0.08)',
        ink: '#fdf7ea',
        muted: '#d5c7a9',
        accent: '#e3b863',
        border: 'rgba(227,184,99,0.5)',
        assPrimary: '&H0063B8E3',
        assOutline: '&H00241309',
      };
    case 'burgundy':
      return {
        bg: 'radial-gradient(circle at 50% 30%, #631d2e 0%, #3a0f1c 65%, #20070f 100%)',
        bgSolid: '#3a0f1c',
        panel: 'rgba(255,245,235,0.08)',
        ink: '#fff7ee',
        muted: '#e6c9be',
        accent: '#e8c07d',
        border: 'rgba(232,192,125,0.5)',
        assPrimary: '&H007DC0E8',
        assOutline: '&H000F0720',
      };
    case 'cream':
      return {
        bg: 'radial-gradient(circle at 50% 30%, #fffaf0 0%, #f3e6cc 75%, #e5d2ae 100%)',
        bgSolid: '#f5ebd6',
        panel: 'rgba(92,58,33,0.07)',
        ink: '#261a12',
        muted: '#5d4736',
        accent: '#8c3b2b',
        border: 'rgba(139,98,60,0.48)',
        assPrimary: '&H002B3B8C',
        assOutline: '&H00F0FAFF',
      };
    case 'emerald':
      return {
        bg: 'radial-gradient(circle at 50% 30%, #1a4a3a 0%, #0d2b22 65%, #071913 100%)',
        bgSolid: '#0d2b22',
        panel: 'rgba(246,255,250,0.08)',
        ink: '#f5fbf7',
        muted: '#c2ded0',
        accent: '#dfc174',
        border: 'rgba(223,193,116,0.48)',
        assPrimary: '&H0074C1DF',
        assOutline: '&H00131907',
      };
    case 'oak':
    default:
      return {
        bg: 'radial-gradient(circle at 50% 30%, #4d2f1c 0%, #26170e 68%, #150c07 100%)',
        bgSolid: '#26170e',
        panel: 'rgba(255,248,236,0.08)',
        ink: '#fffaf0',
        muted: '#e6d4b7',
        accent: '#f0c46c',
        border: 'rgba(212,166,82,0.55)',
        assPrimary: '&H006CC4F0',
        assOutline: '&H00070C15',
      };
  }
}

const FONT_STACK_SERIF = "'Literata', Georgia, 'Times New Roman', serif";
const FONT_STACK_SANS = "'Noto Sans', 'Segoe UI', system-ui, sans-serif";

function scenerySvg(preset: SceneryPresetId): string {
  switch (preset) {
    case 'moonlit-lake':
      return `<svg viewBox="0 0 1920 1080" preserveAspectRatio="xMidYMid slice" width="1920" height="1080">
        <defs>
          <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#071226"/><stop offset="58%" stop-color="#142b4f"/><stop offset="100%" stop-color="#22446d"/></linearGradient>
          <radialGradient id="moonGlow" cx="72%" cy="27%" r="28%"><stop offset="0%" stop-color="#fff8e1" stop-opacity="0.95"/><stop offset="22%" stop-color="#cfe4ff" stop-opacity="0.38"/><stop offset="100%" stop-color="#142b4f" stop-opacity="0"/></radialGradient>
          <linearGradient id="water" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#173157"/><stop offset="100%" stop-color="#050c1a"/></linearGradient>
        </defs>
        <rect width="1920" height="1080" fill="url(#sky)"/>
        <rect width="1920" height="1080" fill="url(#moonGlow)"/>
        <g fill="#fff8e7" opacity="0.72">
          <circle cx="210" cy="140" r="2.2"/><circle cx="430" cy="210" r="1.8"/><circle cx="680" cy="110" r="2.4"/>
          <circle cx="940" cy="180" r="1.6"/><circle cx="1120" cy="95" r="2.2"/><circle cx="1640" cy="160" r="2.5"/>
          <circle cx="1780" cy="260" r="1.7"/><circle cx="320" cy="310" r="1.6"/><circle cx="840" cy="265" r="1.9"/>
        </g>
        <circle cx="1380" cy="285" r="74" fill="#fff9e8"/>
        <path d="M0 640 L260 510 L510 580 L820 470 L1140 570 L1490 480 L1760 545 L1920 510 L1920 660 L0 660 Z" fill="#0d1f3a"/>
        <path d="M0 660 L190 560 L410 620 L690 540 L990 615 L1310 555 L1620 610 L1920 565 L1920 680 L0 680 Z" fill="#081529"/>
        <rect y="660" width="1920" height="420" fill="url(#water)"/>
        <g fill="#dfeeff" opacity="0.34">
          <rect x="1310" y="690" width="140" height="5" rx="3"/><rect x="1325" y="715" width="115" height="4" rx="2"/>
          <rect x="1295" y="745" width="168" height="4" rx="2"/><rect x="1335" y="778" width="96" height="3.5" rx="2"/>
          <rect x="1315" y="815" width="130" height="3" rx="2"/><rect x="1340" y="855" width="84" height="3" rx="2"/>
        </g>
        <path d="M0 1080 L0 580 L70 620 L115 540 L165 650 L220 595 L285 690 L350 760 L1920 760 L1920 1080 Z" fill="#040912" opacity="0.55"/>
      </svg>`;
    case 'golden-forest':
      return `<svg viewBox="0 0 1920 1080" preserveAspectRatio="xMidYMid slice" width="1920" height="1080">
        <defs>
          <linearGradient id="fbg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#3c2310"/><stop offset="48%" stop-color="#7c471b"/><stop offset="100%" stop-color="#221208"/></linearGradient>
          <radialGradient id="sun" cx="68%" cy="22%" r="48%"><stop offset="0%" stop-color="#ffe7a3" stop-opacity="0.92"/><stop offset="40%" stop-color="#e39a3b" stop-opacity="0.36"/><stop offset="100%" stop-color="#3c2310" stop-opacity="0"/></radialGradient>
        </defs>
        <rect width="1920" height="1080" fill="url(#fbg)"/>
        <rect width="1920" height="1080" fill="url(#sun)"/>
        <g fill="#ffe9b0" opacity="0.13">
          <polygon points="1280,180 560,1080 780,1080"/><polygon points="1340,200 940,1080 1160,1080"/><polygon points="1220,160 220,1080 390,1080"/>
        </g>
        <g fill="#2b160a" opacity="0.72">
          <rect x="140" y="0" width="54" height="1080"/><rect x="430" y="0" width="38" height="1080"/><rect x="820" y="0" width="28" height="1080"/>
          <rect x="1520" y="0" width="46" height="1080"/><rect x="1760" y="0" width="64" height="1080"/>
        </g>
        <g fill="#d9872b" opacity="0.32">
          <circle cx="240" cy="240" r="190"/><circle cx="520" cy="180" r="160"/><circle cx="1580" cy="250" r="220"/><circle cx="1790" cy="140" r="170"/>
        </g>
        <path d="M0 860 Q480 800 960 855 T1920 835 L1920 1080 L0 1080 Z" fill="#1e0f07"/>
      </svg>`;
    case 'antique-piano':
      return `<svg viewBox="0 0 1920 1080" preserveAspectRatio="xMidYMid slice" width="1920" height="1080">
        <defs>
          <radialGradient id="pbg" cx="50%" cy="35%" r="72%"><stop offset="0%" stop-color="#4e3320"/><stop offset="65%" stop-color="#28180e"/><stop offset="100%" stop-color="#140b06"/></radialGradient>
        </defs>
        <rect width="1920" height="1080" fill="url(#pbg)"/>
        <g stroke="#e6be72" stroke-opacity="0.16" stroke-width="2" fill="none">
          <line x1="0" y1="220" x2="1920" y2="220"/><line x1="0" y1="252" x2="1920" y2="252"/><line x1="0" y1="284" x2="1920" y2="284"/><line x1="0" y1="316" x2="1920" y2="316"/><line x1="0" y1="348" x2="1920" y2="348"/>
          <line x1="0" y1="470" x2="1920" y2="470"/><line x1="0" y1="502" x2="1920" y2="502"/><line x1="0" y1="534" x2="1920" y2="534"/><line x1="0" y1="566" x2="1920" y2="566"/><line x1="0" y1="598" x2="1920" y2="598"/>
        </g>
        <g transform="translate(0, 740)">
          <rect x="0" y="0" width="1920" height="340" fill="#190e08"/>
          ${Array.from({ length: 24 }, (_, i) => `<rect x="${i * 80 + 3}" y="18" width="74" height="310" rx="5" fill="#f7efde" opacity="0.88"/>`).join('')}
          ${Array.from({ length: 24 }, (_, i) => ([0, 1, 3, 4, 5].includes(i % 7) ? `<rect x="${i * 80 + 52}" y="18" width="46" height="196" rx="4" fill="#1b120d"/>` : '')).join('')}
        </g>
        <rect width="1920" height="1080" fill="url(#pbg)" opacity="0.22"/>
      </svg>`;
    case 'starlit-mountains':
      return `<svg viewBox="0 0 1920 1080" preserveAspectRatio="xMidYMid slice" width="1920" height="1080">
        <defs>
          <linearGradient id="msky" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#0b0820"/><stop offset="55%" stop-color="#221949"/><stop offset="100%" stop-color="#4e2e5c"/></linearGradient>
        </defs>
        <rect width="1920" height="1080" fill="url(#msky)"/>
        <g fill="#fff8e8" opacity="0.82">
          <circle cx="150" cy="120" r="2.5"/><circle cx="310" cy="240" r="1.7"/><circle cx="520" cy="95" r="2.2"/>
          <circle cx="760" cy="175" r="2.6"/><circle cx="1010" cy="110" r="1.9"/><circle cx="1290" cy="205" r="2.4"/>
          <circle cx="1510" cy="130" r="2.8"/><circle cx="1720" cy="210" r="2"/><circle cx="1830" cy="95" r="2.3"/>
        </g>
        <path d="M0 780 L290 480 L590 660 L960 410 L1320 630 L1610 450 L1920 650 L1920 1080 L0 1080 Z" fill="#1b1438"/>
        <path d="M0 860 L380 610 L760 770 L1180 560 L1580 760 L1920 620 L1920 1080 L0 1080 Z" fill="#110c24"/>
        <path d="M0 950 Q520 880 1040 940 T1920 910 L1920 1080 L0 1080 Z" fill="#090614"/>
      </svg>`;
    case 'ocean-sunset':
      return `<svg viewBox="0 0 1920 1080" preserveAspectRatio="xMidYMid slice" width="1920" height="1080">
        <defs>
          <linearGradient id="osky" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#1b1e3b"/><stop offset="48%" stop-color="#7c3a3e"/><stop offset="82%" stop-color="#df8743"/><stop offset="100%" stop-color="#f5c676"/></linearGradient>
          <linearGradient id="osea" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#4e2e36"/><stop offset="45%" stop-color="#241c30"/><stop offset="100%" stop-color="#100d1a"/></linearGradient>
        </defs>
        <rect width="1920" height="620" fill="url(#osky)"/>
        <circle cx="960" cy="600" r="130" fill="#ffe7a6" opacity="0.92"/>
        <rect y="600" width="1920" height="480" fill="url(#osea)"/>
        <g fill="#f7c875" opacity="0.42">
          <rect x="810" y="625" width="300" height="6" rx="3"/><rect x="840" y="655" width="240" height="5" rx="3"/>
          <rect x="875" y="690" width="170" height="4" rx="2"/><rect x="900" y="730" width="120" height="4" rx="2"/>
          <rect x="915" y="775" width="90" height="3" rx="2"/>
        </g>
      </svg>`;
    case 'concert-hall':
    default:
      return `<svg viewBox="0 0 1920 1080" preserveAspectRatio="xMidYMid slice" width="1920" height="1080">
        <defs>
          <radialGradient id="hbg" cx="50%" cy="38%" r="72%"><stop offset="0%" stop-color="#693c20"/><stop offset="52%" stop-color="#351b12"/><stop offset="100%" stop-color="#140907"/></radialGradient>
          <radialGradient id="spot" cx="50%" cy="22%" r="48%"><stop offset="0%" stop-color="#ffdfa0" stop-opacity="0.34"/><stop offset="100%" stop-color="#351b12" stop-opacity="0"/></radialGradient>
        </defs>
        <rect width="1920" height="1080" fill="url(#hbg)"/>
        <rect width="1920" height="1080" fill="url(#spot)"/>
        <g stroke="#e0b25d" stroke-opacity="0.22" stroke-width="3" fill="none">
          <path d="M220 1080 L220 340 Q960 60 1700 340 L1700 1080"/>
          <path d="M320 1080 L320 390 Q960 155 1600 390 L1600 1080"/>
        </g>
        <g fill="#ffdf9e" opacity="0.26">
          <circle cx="420" cy="310" r="18"/><circle cx="680" cy="240" r="14"/><circle cx="960" cy="215" r="20"/>
          <circle cx="1240" cy="240" r="14"/><circle cx="1500" cy="310" r="18"/>
        </g>
        <path d="M0 0 Q190 360 140 1080 L0 1080 Z" fill="#4f1320" opacity="0.72"/>
        <path d="M1920 0 Q1730 360 1780 1080 L1920 1080 Z" fill="#4f1320" opacity="0.72"/>
      </svg>`;
  }
}

export function renderSceneryBackdropHtml(
  preset: SceneryPresetId,
  opts: { title?: string; artist?: string; programTitle?: string; showTitleOverlay?: boolean } = {},
): string {
  const showOverlay = opts.showTitleOverlay !== false && Boolean(opts.title?.trim() || opts.artist?.trim());
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"/><style>
    *{box-sizing:border-box;margin:0;padding:0}
    html,body{width:1920px;height:1080px;overflow:hidden;background:#140c08;position:relative;font-family:${FONT_STACK_SERIF}}
    .bg{position:absolute;inset:0}
    .veil{position:absolute;inset:0;background:linear-gradient(180deg,rgba(12,7,4,0.22) 0%,rgba(12,7,4,0.06) 52%,rgba(12,7,4,0.68) 100%)}
    .frame{position:absolute;inset:34px;border:2px solid rgba(235,194,114,0.34);border-radius:22px;pointer-events:none}
    .overlay{position:absolute;left:96px;right:96px;bottom:84px;display:flex;flex-direction:column;gap:10px;text-shadow:0 4px 20px rgba(0,0,0,0.65)}
    .kicker{font-family:${FONT_STACK_SANS};font-size:22px;font-weight:700;letter-spacing:0.14em;text-transform:uppercase;color:#f3ca7c}
    .title{font-size:58px;font-weight:700;color:#fffaf0;line-height:1.14}
    .artist{font-family:${FONT_STACK_SANS};font-size:28px;color:#ead9bc;font-weight:500}
  </style></head><body>
    <div class="bg">${scenerySvg(preset)}</div>
    <div class="veil"></div>
    <div class="frame"></div>
    ${showOverlay ? `<div class="overlay">
      ${opts.programTitle ? `<div class="kicker">${escText(opts.programTitle)}</div>` : ''}
      ${opts.title ? `<div class="title">${escText(opts.title)}</div>` : ''}
      ${opts.artist ? `<div class="artist">${escText(opts.artist)}</div>` : ''}
    </div>` : ''}
  </body></html>`;
}

export function renderVisualizerFrameHtml(
  theme: ConcertVisualTheme,
  style: VisualizerStyleId,
  opts: { title?: string; artist?: string; programTitle?: string } = {},
): string {
  const pal = visualPalette(theme);
  const styleLabel = style === 'brass-bars' ? 'Concert Hall Spectrum' : style === 'dual-ribbon' ? 'Classical Stereo Ribbon' : 'Golden Sound Wave';
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"/><style>
    *{box-sizing:border-box;margin:0;padding:0}
    html,body{width:1920px;height:1080px;overflow:hidden;background:${pal.bg};color:${pal.ink};font-family:${FONT_STACK_SERIF}}
    .stage{width:100%;height:100%;padding:56px 80px;display:flex;flex-direction:column;justify-content:space-between}
    .head{display:flex;flex-direction:column;align-items:center;text-align:center;gap:12px}
    .kicker{font-family:${FONT_STACK_SANS};font-size:20px;font-weight:700;letter-spacing:0.16em;text-transform:uppercase;color:${pal.accent}}
    .title{font-size:56px;font-weight:700;line-height:1.15;max-width:1540px}
    .artist{font-family:${FONT_STACK_SANS};font-size:26px;color:${pal.muted};font-weight:500}
    .vis-well{height:440px;margin:24px 40px;border-radius:24px;border:2px solid ${pal.border};background:rgba(0,0,0,0.28);box-shadow:inset 0 8px 34px rgba(0,0,0,0.45)}
    .foot{display:flex;justify-content:space-between;align-items:center;font-family:${FONT_STACK_SANS};font-size:19px;color:${pal.muted};padding:0 40px}
  </style></head><body>
    <div class="stage">
      <div class="head">
        ${opts.programTitle ? `<div class="kicker">${escText(opts.programTitle)}</div>` : ''}
        <div class="title">${escText(opts.title || 'Now Playing')}</div>
        ${opts.artist ? `<div class="artist">${escText(opts.artist)}</div>` : ''}
      </div>
      <div class="vis-well"></div>
      <div class="foot"><span>${escText(styleLabel)}</span><span>Program Builder Concert Hall</span></div>
    </div>
  </body></html>`;
}

export function renderPortraitFrameHtml(
  theme: ConcertVisualTheme,
  opts: { title?: string; artist?: string; programTitle?: string; caption?: string; imageSrc?: string; storyText?: string } = {},
): string {
  const pal = visualPalette(theme);
  const hasStory = Boolean(opts.storyText?.trim());
  const hasImg = Boolean(opts.imageSrc);
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"/><style>
    *{box-sizing:border-box;margin:0;padding:0}
    html,body{width:1920px;height:1080px;overflow:hidden;background:${pal.bg};color:${pal.ink};font-family:${FONT_STACK_SERIF}}
    .stage{width:100%;height:100%;padding:56px 76px;display:flex;flex-direction:column}
    .frame{flex:1;border:2px solid ${pal.border};border-radius:24px;background:${pal.panel};padding:46px 56px;display:flex;flex-direction:column;justify-content:space-between;gap:24px}
    .kicker{font-family:${FONT_STACK_SANS};font-size:20px;font-weight:700;letter-spacing:0.14em;text-transform:uppercase;color:${pal.accent};display:flex;justify-content:space-between}
    .body{flex:1;min-height:0;display:${hasStory && hasImg ? 'grid' : 'flex'};${hasStory && hasImg ? 'grid-template-columns:0.9fr 1.1fr;gap:52px;align-items:center' : 'flex-direction:column;align-items:center;justify-content:center;gap:22px;text-align:center'}}
    .fig{display:flex;flex-direction:column;align-items:center;gap:12px;max-height:100%}
    .fig img{max-width:100%;max-height:${hasStory ? '650px' : '600px'};object-fit:contain;border-radius:18px;border:3px solid ${pal.border};box-shadow:0 22px 52px rgba(0,0,0,0.42)}
    .fig figcaption{font-family:${FONT_STACK_SANS};font-size:20px;color:${pal.muted}}
    .copy{display:flex;flex-direction:column;gap:16px}
    .title{font-size:${hasStory ? '52px' : '54px'};font-weight:700;line-height:1.15}
    .artist{font-family:${FONT_STACK_SANS};font-size:26px;color:${pal.accent};font-weight:600}
    .rule{width:96px;height:4px;background:${pal.accent};border-radius:2px;${hasStory && hasImg ? '' : 'margin:0 auto'}}
    .story{font-size:31px;line-height:1.52;color:${pal.ink};max-height:460px;overflow:hidden}
  </style></head><body>
    <div class="stage"><div class="frame">
      <div class="kicker"><span>${escText(opts.programTitle || 'Concert Presentation')}</span><span>${escText(opts.artist || '')}</span></div>
      <div class="body">
        ${hasImg ? `<figure class="fig"><img src="${escText(opts.imageSrc!)}" alt="" />${opts.caption ? `<figcaption>${escText(opts.caption)}</figcaption>` : ''}</figure>` : ''}
        <div class="copy">
          ${opts.artist && !hasStory ? `<div class="artist">${escText(opts.artist)}</div>` : ''}
          <h1 class="title">${escText(opts.title || 'Featured Presentation')}</h1>
          <div class="rule"></div>
          ${hasStory ? `<div class="story">${escText(opts.storyText!).replace(/\n+/g, '<br><br>')}</div>` : ''}
        </div>
      </div>
      <div></div>
    </div></div>
  </body></html>`;
}

export function renderCurtainCardHtml(
  cfg: CurtainCardConfig,
  opts: { programTitle?: string; imageSrc?: string } = {},
): string {
  const pal = visualPalette(cfg.theme);
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"/><style>
    *{box-sizing:border-box;margin:0;padding:0}
    html,body{width:1920px;height:1080px;overflow:hidden;background:${pal.bg};color:${pal.ink};font-family:${FONT_STACK_SERIF}}
    .outer{width:100%;height:100%;padding:52px;display:flex}
    .inner{flex:1;border:4px solid ${pal.border};outline:2px solid ${pal.border};outline-offset:-18px;border-radius:24px;background:${pal.panel};display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;padding:70px 110px;gap:24px}
    .kicker{font-family:${FONT_STACK_SANS};font-size:22px;font-weight:800;letter-spacing:0.18em;text-transform:uppercase;color:${pal.accent}}
    .photo{max-width:440px;max-height:300px;object-fit:contain;border-radius:16px;border:3px solid ${pal.border};box-shadow:0 18px 42px rgba(0,0,0,0.4)}
    .title{font-size:74px;font-weight:700;line-height:1.12;max-width:1420px}
    .rule{width:140px;height:4px;background:${pal.accent};border-radius:2px}
    .sub{font-family:${FONT_STACK_SANS};font-size:32px;line-height:1.45;color:${pal.muted};max-width:1280px;font-weight:500}
    .foot{margin-top:14px;padding:10px 26px;border-radius:999px;border:1.5px solid ${pal.border};font-family:${FONT_STACK_SANS};font-size:22px;font-weight:700;color:${pal.accent}}
  </style></head><body>
    <div class="outer"><div class="inner">
      ${opts.programTitle ? `<div class="kicker">${escText(opts.programTitle)}</div>` : ''}
      ${opts.imageSrc ? `<img class="photo" src="${escText(opts.imageSrc)}" alt="" />` : ''}
      <h1 class="title">${escText(cfg.headline || opts.programTitle || 'Evening Concert')}</h1>
      <div class="rule"></div>
      ${cfg.subtitle ? `<p class="sub">${escText(cfg.subtitle)}</p>` : ''}
      ${cfg.footer ? `<div class="foot">${escText(cfg.footer)}</div>` : ''}
    </div></div>
  </body></html>`;
}

export function renderCountdownBackdropHtml(
  cfg: CountdownConfig,
  opts: { programTitle?: string } = {},
): string {
  const pal = visualPalette(cfg.theme);
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"/><style>
    *{box-sizing:border-box;margin:0;padding:0}
    html,body{width:1920px;height:1080px;overflow:hidden;background:${pal.bg};color:${pal.ink};font-family:${FONT_STACK_SERIF}}
    .outer{width:100%;height:100%;padding:56px;display:flex}
    .inner{flex:1;border:3px solid ${pal.border};border-radius:24px;background:${pal.panel};display:flex;flex-direction:column;align-items:center;justify-content:space-between;text-align:center;padding:72px 100px}
    .top{display:flex;flex-direction:column;align-items:center;gap:14px}
    .kicker{font-family:${FONT_STACK_SANS};font-size:22px;font-weight:800;letter-spacing:0.18em;text-transform:uppercase;color:${pal.accent}}
    .title{font-size:62px;font-weight:700;line-height:1.15}
    .clock-well{width:640px;height:260px;border-radius:28px;border:3px solid ${pal.border};background:rgba(0,0,0,0.34);box-shadow:inset 0 8px 30px rgba(0,0,0,0.45)}
    .sub{font-family:${FONT_STACK_SANS};font-size:28px;color:${pal.muted};max-width:1240px;line-height:1.45}
  </style></head><body>
    <div class="outer"><div class="inner">
      <div class="top">
        ${opts.programTitle ? `<div class="kicker">${escText(opts.programTitle)}</div>` : ''}
        <h1 class="title">${escText(cfg.headline || 'Intermission')}</h1>
      </div>
      <div class="clock-well"></div>
      <p class="sub">${escText(cfg.subtitle || 'Program resumes shortly')}</p>
    </div></div>
  </body></html>`;
}

function fmtAssTime(sec: number): string {
  const totalCs = Math.max(0, Math.round(sec * 100));
  const cs = totalCs % 100;
  const s = Math.floor(totalCs / 100) % 60;
  const m = Math.floor(totalCs / 6000) % 60;
  const h = Math.floor(totalCs / 360000);
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

/** Generates a 1-second-ticking ASS v4+ countdown clock script centered inside `renderCountdownBackdropHtml`'s clock well. */
export function generateCountdownAss(durationSec: number, theme: ConcertVisualTheme): string {
  const total = Math.max(3, Math.min(3600, Math.round(durationSec || 60)));
  const pal = visualPalette(theme);
  const lines: string[] = [
    '[Script Info]',
    'ScriptType: v4.00+',
    'PlayResX: 1920',
    'PlayResY: 1080',
    'WrapStyle: 2',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: Clock,DejaVu Sans,168,${pal.assPrimary},${pal.assPrimary},${pal.assOutline},&H64000000,-1,0,0,0,100,100,4,0,1,4,2,5,40,40,40,1`,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];

  for (let t = 0; t < total; t++) {
    const rem = total - t;
    const mm = Math.floor(rem / 60);
    const ss = rem % 60;
    const label = `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
    lines.push(`Dialogue: 0,${fmtAssTime(t)},${fmtAssTime(t + 1)},Clock,,0,0,0,,{\\pos(960,565)}${label}`);
  }
  return lines.join('\n') + '\n';
}

export function renderLyricsGuideHtml(
  theme: ConcertVisualTheme,
  opts: { title?: string; artist?: string; programTitle?: string; text: string; mode: 'page' | 'scroll' },
): { html: string; height: number } {
  const pal = visualPalette(theme);
  const rawLines = (opts.text || '').replace(/\r\n?/g, '\n').split('\n');
  const bodyHtml = rawLines
    .map((l) => (l.trim() ? `<p>${escText(l)}</p>` : '<p class="sp">&nbsp;</p>'))
    .join('\n');

  if (opts.mode === 'page') {
    const len = opts.text.length;
    const fontSize = len > 900 ? '26px' : len > 450 ? '32px' : '40px';
    const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"/><style>
      *{box-sizing:border-box;margin:0;padding:0}
      html,body{width:1920px;height:1080px;overflow:hidden;background:${pal.bg};color:${pal.ink};font-family:${FONT_STACK_SERIF}}
      .stage{width:100%;height:100%;padding:54px 86px;display:flex}
      .card{flex:1;border:2px solid ${pal.border};border-radius:24px;background:${pal.panel};padding:48px 72px;display:flex;flex-direction:column;gap:22px}
      .head{display:flex;justify-content:space-between;align-items:baseline;border-bottom:2px solid ${pal.border};padding-bottom:18px}
      .title{font-size:48px;font-weight:700}
      .artist{font-family:${FONT_STACK_SANS};font-size:24px;color:${pal.accent};font-weight:600}
      .lyrics{flex:1;overflow:hidden;font-size:${fontSize};line-height:1.58;column-count:${len > 550 ? 2 : 1};column-gap:64px}
      .lyrics p{margin-bottom:0.35em}
      .lyrics p.sp{height:0.65em}
    </style></head><body>
      <div class="stage"><div class="card">
        <div class="head"><h1 class="title">${escText(opts.title || 'Lyrics & Listening Guide')}</h1><span class="artist">${escText(opts.artist || opts.programTitle || '')}</span></div>
        <div class="lyrics">${bodyHtml}</div>
      </div></div>
    </body></html>`;
    return { html, height: 1080 };
  }

  // Tall scrolling concert parchment/hall document (top padding 360px, bottom padding 420px -> smooth scroll!)
  const estHeight = Math.min(7200, Math.max(1620, 760 + rawLines.length * 64));
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"/><style>
    *{box-sizing:border-box;margin:0;padding:0}
    html,body{width:1920px;height:${estHeight}px;overflow:hidden;background:${pal.bgSolid};color:${pal.ink};font-family:${FONT_STACK_SERIF}}
    .wrap{width:100%;height:100%;padding:260px 220px 360px;display:flex;flex-direction:column;align-items:center;text-align:center;gap:22px}
    .kicker{font-family:${FONT_STACK_SANS};font-size:24px;font-weight:700;letter-spacing:0.14em;text-transform:uppercase;color:${pal.accent}}
    .title{font-size:62px;font-weight:700;line-height:1.15}
    .artist{font-family:${FONT_STACK_SANS};font-size:28px;color:${pal.muted}}
    .rule{width:120px;height:4px;background:${pal.accent};border-radius:2px;margin:10px 0 26px}
    .lyrics{font-size:40px;line-height:1.65;max-width:1380px}
    .lyrics p{margin-bottom:0.38em}
    .lyrics p.sp{height:0.8em}
  </style></head><body>
    <div class="wrap">
      ${opts.programTitle ? `<div class="kicker">${escText(opts.programTitle)}</div>` : ''}
      <h1 class="title">${escText(opts.title || 'Listening Guide')}</h1>
      ${opts.artist ? `<div class="artist">${escText(opts.artist)}</div>` : ''}
      <div class="rule"></div>
      <div class="lyrics">${bodyHtml}</div>
    </div>
  </body></html>`;
  return { html, height: estHeight };
}

export function renderCombineAudioSlateHtml(opts: { title: string; artist?: string; isPause?: boolean; programTitle?: string }): string {
  const pal = visualPalette('oak');
  if (opts.isPause) {
    return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"/><style>
      *{box-sizing:border-box;margin:0;padding:0}
      html,body{width:1920px;height:1080px;overflow:hidden;background:#120c08;display:flex;align-items:center;justify-content:center}
    </style></head><body></body></html>`;
  }
  return renderCurtainCardHtml(
    {
      theme: 'oak',
      headline: opts.title || 'Audio Segment',
      subtitle: opts.artist || '',
      durationSec: 5,
      audioMode: 'silence',
    },
    { programTitle: opts.programTitle },
  );
}
