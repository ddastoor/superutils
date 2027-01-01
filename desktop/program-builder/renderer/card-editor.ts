// Colorful Audience Display Card(s) Editor for Program Builder Desktop.
// - MP4 panels: 0, 1, or N optional cards forming a 30% right-hand side-card slideshow spread evenly across the video
//   (renders live & slidable in/out in Concert Mode with instant builds; optional baking into One Long Movie / USB .mp4!).
// - MP3 panels: 0, 1, or N cards forming a full-screen slideshow (auto-baked into universal 1080p MP4!).
import type { ProgramItem } from '../../../src/lib/program';
import {
  CARD_THEMES,
  type CardAdvanceMode,
  type CardLayout,
  type CardThemeId,
  type DisplayCard,
} from '../../../src/lib/program-desktop';
import { fitDisplayCardDocument, fmtMinSec, renderDisplayCardDocument } from '../../../src/lib/program-notes';
import { el, type AppCtx } from './app-ctx';

function makeDefaultCard(item: ProgramItem, idx: number): DisplayCard {
  const palette: CardThemeId[] = ['navy', 'burgundy', 'cream', 'emerald', 'amber', 'plum'];
  return {
    id: `dc_${Date.now().toString(36)}_${idx}`,
    theme: palette[idx % palette.length],
    layout: 'photo-left',
    headline: idx === 0 ? (item.title || 'Concert Note') : `Part ${idx + 1}`,
    bodyHtml: '<p>Write a short, engaging story or listening note for the audience here.</p>',
  };
}

export function renderDisplayCardsSection(
  ctx: AppCtx,
  item: ProgramItem,
  serialLabel: string,
  hasBuiltBaseMedia: boolean,
  onMutate: (reRender?: boolean) => void,
): HTMLElement {
  const isVideo = item.kind === 'mp4';
  const getLiveItem = (): ProgramItem =>
    ctx.loaded?.project.items.find((x) => x.id === item.id) || item;
  const getLiveCards = (): DisplayCard[] => {
    const live = getLiveItem();
    return (live.displayCards ||= []);
  };
  const getLiveCard = (cardId: string, fallback: DisplayCard): DisplayCard =>
    getLiveCards().find((c) => c.id === cardId) || fallback;
  const cards = getLiveCards();
  const projDir = ctx.loaded?.dir || '';

  const details = el('details', { class: 'collapsible', 'data-details-key': `${item.id}:cards`, open: cards.length > 0 });
  const summaryTitle = isVideo
    ? (cards.length
        ? `Colorful Video Side-Card Slideshow (${cards.length} card${cards.length === 1 ? '' : 's'} · ${item.showVideoSideCard ? 'Starts open in Concert Mode' : 'Starts collapsed — expandable in Concert Mode'})`
        : 'Optional: Add Colorful Right-Hand Side Cards (Slideshow) beside this Video')
    : (cards.length ? `Colorful Audience Slideshow (${cards.length} card${cards.length === 1 ? '' : 's'} → builds as universal .mp4)` : 'Optional: Add Colorful Audience Display Cards (Slideshow)');

  details.append(
    el('summary', { 'data-tip': 'Add optional short, colorful visual cards to show on the TV or projector while this audio or video plays.' },
      el('span', null, summaryTitle),
      el('span', { class: 'muted' }, cards.length ? 'Click to fold' : 'Click to open'),
    ),
  );

  const body = el('div', { class: 'collapsible-body' });

  body.append(
    el('div', { class: 'row-between', style: 'gap:8px' },
      el('p', { class: 'muted', style: 'margin:0;flex:1' },
        isVideo
          ? 'Add 1 or more colorful right-hand side cards (with photos & bios). When you add 2 or more, they automatically spread evenly across the entire video with smooth crossfades! Editing builds instantaneously for Concert Mode (where you can slide the card in or out anytime), and Movie/USB export lets you choose whether to bake them into the standalone .mp4.'
          : 'Add 1 or more colorful story cards (with a photo & short notes) to display full-screen while this audio plays. Whenever cards are added, clicking Build Segment automatically creates a universal .mp4 video for USB, TV, VLC, and Concert Mode!',
      ),
      el('button', {
        type: 'button',
        class: 'howto-link',
        'data-howto-lesson': '05_two_card_types',
        'data-tip': 'Watch Lesson 5 (~1 min): On-Screen TV/Projector Display Cards vs. Printed Program Booklet Notes.',
        onclick: () => ctx.openQuickGuideModal('05_two_card_types'),
      }, '▶ How-to'),
    ),
  );

  if (isVideo) {
    const toggleRow = el('label', {
      class: 'row',
      style: 'cursor:pointer;font-weight:700',
      'data-tip': 'Start with the colorful right-hand side-card slideshow open in Concert Mode (you can toggle it cleanly anytime via the Side Card: On / Off (C) button in the Concert Mode bottom bar, and choose whether to bake it on Movie/USB export).',
    },
      el('input', {
        type: 'checkbox',
        checked: Boolean(item.showVideoSideCard),
        onchange: (e: Event) => {
          const live = getLiveItem();
          const liveCards = getLiveCards();
          live.showVideoSideCard = (e.target as HTMLInputElement).checked;
          if (live.showVideoSideCard && liveCards.length === 0) liveCards.push(makeDefaultCard(live, 0));
          onMutate(true);
        },
      }),
      'Show right-hand side-card slideshow by default in Concert Mode (slide in/out anytime)',
    );
    body.append(toggleRow);
    if (cards.length > 1) {
      body.append(
        el('div', { class: 'muted', style: 'font-size:0.9em;font-weight:600' }, `✓ ${cards.length} side cards will spread evenly across the full length of this video with smooth crossfades.`),
      );
    }
  } else {
    if (cards.length > 1) {
      const modeSel = el('select', {
        class: 'select',
        value: item.cardAdvanceMode || 'auto',
        'data-tip': 'Choose whether multiple cards advance evenly across the track, at exact timestamps you pick, or manually when you click Next Card in Concert Mode.',
        onchange: (e: Event) => {
          getLiveItem().cardAdvanceMode = (e.target as HTMLSelectElement).value as CardAdvanceMode;
          onMutate(true);
        },
      },
        el('option', { value: 'auto', selected: (item.cardAdvanceMode || 'auto') === 'auto' }, 'Auto-space evenly across the audio (Recommended)'),
        el('option', { value: 'timed', selected: item.cardAdvanceMode === 'timed' }, 'Show each card at a specific time (e.g. 1:15)'),
        el('option', { value: 'manual', selected: item.cardAdvanceMode === 'manual' }, 'Manual advance in Concert Mode (USB MP4 spaces evenly)'),
      );
      body.append(el('div', { class: 'row' }, el('strong', null, 'How cards advance:'), modeSel));
    }
  }

  // Render each card editor
  cards.forEach((card, cIdx) => {
    const cardBox = el('div', { class: 'card col', style: 'padding:14px 16px' });

    const headActs = el('div', { class: 'row' },
      cIdx > 0 && el('button', {
        type: 'button', class: 'btn sm', 'data-tip': 'Show this card earlier in the slideshow.', onclick: () => {
          const liveCards = getLiveCards();
          const idx = liveCards.findIndex((c) => c.id === card.id);
          if (idx > 0) {
            const [m] = liveCards.splice(idx, 1);
            liveCards.splice(idx - 1, 0, m);
          }
          onMutate(true);
        },
      }, 'Move Up'),
      cIdx < cards.length - 1 && el('button', {
        type: 'button', class: 'btn sm', 'data-tip': 'Show this card later in the slideshow.', onclick: () => {
          const liveCards = getLiveCards();
          const idx = liveCards.findIndex((c) => c.id === card.id);
          if (idx >= 0 && idx < liveCards.length - 1) {
            const [m] = liveCards.splice(idx, 1);
            liveCards.splice(idx + 1, 0, m);
          }
          onMutate(true);
        },
      }, 'Move Down'),
      el('button', {
        type: 'button', class: 'btn sm', 'data-tip': 'Copy this card’s headline and notes straight into your overall Program Notes handout.', onclick: () => {
          const proj = ctx.loaded?.project;
          if (!proj || !proj.notes) return;
          const lc = getLiveCard(card.id, card);
          proj.notes.bodyHtml += `\n<h3>${lc.headline || getLiveItem().title}</h3>\n${lc.bodyHtml || ''}`;
          ctx.toast('Copied this card into Program Notes!', 'ok');
          void ctx.saveProjectNow();
        },
      }, 'Copy to Program Notes'),
      el('button', {
        type: 'button', class: 'btn sm danger', 'data-tip': 'Delete this on-screen display card from this segment.', onclick: async () => {
          const liveItem = ctx.loaded?.project.items.find((x) => x.id === item.id) || item;
          const liveCards = (liveItem.displayCards ||= []);
          const targetIdx = liveCards.findIndex((c) => c.id === card.id);
          if (targetIdx >= 0) liveCards.splice(targetIdx, 1);
          else if (cIdx < liveCards.length) liveCards.splice(cIdx, 1);
          if (isVideo && liveCards.length === 0) liveItem.showVideoSideCard = false;
          ctx.toast('Removed display card', 'info');
          onMutate(true);
        },
      }, 'Remove Card'),
    );

    cardBox.append(
      el('div', { class: 'row-between' },
        el('strong', null, isVideo
          ? (cards.length > 1 ? `Right-Hand Side Card ${cIdx + 1} of ${cards.length}` : 'Right-Hand Video Side Card')
          : `Slideshow Card ${cIdx + 1} of ${cards.length}`),
        headActs,
      ),
    );

    // Optional per-card start timestamp when mode === 'timed'
    if (!isVideo && item.cardAdvanceMode === 'timed') {
      const startIn = el('input', {
        class: 'input',
        style: 'width:130px',
        placeholder: 'e.g. 1:15',
        value: card.startSec !== undefined ? fmtMinSec(card.startSec) : (cIdx === 0 ? '0:00' : ''),
        onchange: (e: Event) => {
          const lc = getLiveCard(card.id, card);
          const raw = (e.target as HTMLInputElement).value.trim();
          const parts = raw.split(':').map(Number);
          if (parts.length === 2 && !parts.some(Number.isNaN)) lc.startSec = parts[0] * 60 + parts[1];
          else if (!Number.isNaN(Number(raw))) lc.startSec = Math.max(0, Number(raw));
          onMutate(false);
        },
      });
      cardBox.append(el('div', { class: 'row' }, el('span', { class: 'muted' }, 'Show this card starting at:'), startIn));
    }

    // 6 Curated Concert Theme Swatches
    const swatches = el('div', { class: 'theme-swatches' },
      ...CARD_THEMES.map((t) =>
        el('button', {
          type: 'button',
          class: `theme-swatch ${card.theme === t.id ? 'on' : ''}`,
          style: `background:${t.bg};color:${t.ink};`,
          'data-tip': `Style this audience screen card with the "${t.name}" concert color theme.`,
          onclick: () => { getLiveCard(card.id, card).theme = t.id; onMutate(true); },
        }, t.name),
      ),
    );
    cardBox.append(el('div', { class: 'col', style: 'gap:6px' }, el('span', { class: 'muted' }, 'Concert Card Theme:'), swatches));

    // Layout picker (for fullscreen MP3 cards)
    if (!isVideo) {
      const layouts: Array<[CardLayout, string]> = [
        ['photo-left', 'Photo Left + Story'],
        ['photo-right', 'Story + Photo Right'],
        ['top-banner', 'Top Banner + Story'],
        ['story-only', 'Story Only (No Photo)'],
      ];
      cardBox.append(
        el('div', { class: 'row' },
          el('span', { class: 'muted' }, 'Layout:'),
          ...layouts.map(([id, lbl]) =>
            el('button', {
              type: 'button',
              class: `btn sm ${card.layout === id ? 'primary' : ''}`,
              'data-tip': `Arrange this display card as "${lbl}".`,
              onclick: () => { getLiveCard(card.id, card).layout = id; onMutate(true); },
            }, lbl),
          ),
        ),
      );
    }

    // Headline + Photo buttons
    const previewIframe = el('iframe', { sandbox: 'allow-same-origin' }) as HTMLIFrameElement;
    previewIframe.onload = () => {
      try { fitDisplayCardDocument(previewIframe.contentDocument); } catch { /* ignore */ }
    };
    const updatePreview = () => {
      const live = getLiveItem();
      const lc = getLiveCard(card.id, card);
      const liveCards = getLiveCards();
      const liveIdx = Math.max(0, liveCards.findIndex((c) => c.id === lc.id));
      const imgUrl = lc.imageFile && projDir
        ? ctx.bridge.getProjectMediaUrl(projDir, `_program_data/card_images/${lc.imageFile}`)
        : undefined;
      previewIframe.srcdoc = renderDisplayCardDocument(lc, {
        mode: isVideo ? 'sidepane' : 'fullscreen',
        programTitle: ctx.loaded?.project.title,
        itemTitle: live.title,
        artist: live.artist,
        serialLabel,
        slideIndex: liveIdx,
        slideTotal: liveCards.length || cards.length,
        imageSrc: imgUrl,
      });
    };

    const headInput = el('input', {
      class: 'input',
      style: 'flex:1;min-width:220px',
      placeholder: 'Card headline (e.g. Ludwig van Beethoven)',
      value: card.headline || '',
      oninput: (e: Event) => {
        getLiveCard(card.id, card).headline = (e.target as HTMLInputElement).value;
        updatePreview();
        onMutate(false);
      },
    });
    cardBox.append(el('div', { class: 'row' }, el('strong', null, 'Headline:'), headInput));

    // Photo controls
    const photoRow = el('div', { class: 'row' },
      el('button', {
        type: 'button',
        class: 'btn sm',
        'data-tip': 'Choose a picture from your computer to display on this audience TV card.',
        onclick: async () => {
          if (!projDir) return;
          const picked = await ctx.bridge.pickAndStoreImage(projDir, 'card_images');
          if (!picked) return;
          const lc = getLiveCard(card.id, card);
          lc.imageFile = picked.relFile;
          if (lc.layout === 'story-only') lc.layout = 'photo-left';
          onMutate(true);
        },
      }, card.imageFile ? 'Change Photo…' : 'Upload Photo…'),
      el('button', {
        type: 'button',
        class: 'btn sm',
        'data-tip': 'Search Wikipedia and Wikimedia Commons for a composer portrait and short story to place on this display card.',
        onclick: () => {
          ctx.openWikiModal({
            bucket: 'card_images',
            onInsert: ({ title, extract, relFile }) => {
              const lc = getLiveCard(card.id, card);
              if (!lc.headline.trim()) lc.headline = title;
              if (relFile) {
                lc.imageFile = relFile;
                lc.imageCaption = title;
                if (lc.layout === 'story-only') lc.layout = 'photo-left';
              }
              if (extract && (!lc.bodyHtml || lc.bodyHtml.includes('Write a short'))) {
                lc.bodyHtml = `<p>${extract.slice(0, 340)}${extract.length > 340 ? '…' : ''}</p>`;
              }
              onMutate(true);
            },
          });
        },
      }, 'Search Composer Photo (Wikipedia)…'),
      card.imageFile && el('button', {
        type: 'button',
        class: 'btn sm danger',
        'data-tip': 'Remove the picture from this display card.',
        onclick: async () => {
          const liveItem = ctx.loaded?.project.items.find((x) => x.id === item.id) || item;
          const liveCard = liveItem.displayCards?.find((c) => c.id === card.id) || card;
          delete liveCard.imageFile;
          delete liveCard.imageCaption;
          ctx.toast('Removed card photo', 'info');
          onMutate(true);
        },
      }, 'Remove Photo'),
      card.imageFile && el('span', { class: 'badge ok' }, `Photo: ${card.imageFile}`),
    );
    cardBox.append(photoRow);

    if (card.imageFile) {
      cardBox.append(
        el('input', {
          class: 'input',
          placeholder: 'Optional photo caption (e.g. Portrait of Beethoven, 1820)',
          value: card.imageCaption || '',
          oninput: (e: Event) => {
            getLiveCard(card.id, card).imageCaption = (e.target as HTMLInputElement).value;
            updatePreview();
            onMutate(false);
          },
        }),
      );
    }

    // Rich Text Editor for card story
    const rte = el('div', {
      class: 'rte-area',
      contenteditable: 'true',
      style: 'min-height:110px',
      html: card.bodyHtml || '',
      oninput: () => {
        getLiveCard(card.id, card).bodyHtml = rte.innerHTML;
        updatePreview();
        onMutate(false);
      },
    });
    const cmd = (c: string, v?: string) => {
      rte.focus();
      document.execCommand(c, false, v);
      getLiveCard(card.id, card).bodyHtml = rte.innerHTML;
      updatePreview();
      onMutate(false);
    };
    const rteBar = el('div', { class: 'rte-bar' },
      el('button', { type: 'button', class: 'btn sm', 'data-tip': 'Make selected card text Bold.', onclick: () => cmd('bold') }, el('strong', null, 'B')),
      el('button', { type: 'button', class: 'btn sm', 'data-tip': 'Make selected card text Italic.', onclick: () => cmd('italic') }, el('em', null, 'I')),
      el('button', { type: 'button', class: 'btn sm', 'data-tip': 'Add bullet points to this display card.', onclick: () => cmd('insertUnorderedList') }, '• Bullets'),
      el('button', { type: 'button', class: 'btn sm', 'data-tip': 'Format the selected line as a highlighted quote.', onclick: () => cmd('formatBlock', 'blockquote') }, '“ Quote'),
    );
    cardBox.append(el('div', null, rteBar, rte));

    // Live TV Preview (auto-scales cleanly via ResizeObserver across all desktop window sizes!)
    const nativeW = isVideo ? 576 : 1920;
    const previewWrap = el('div', {
      class: 'tv-preview-frame',
      style: isVideo ? 'max-width:min(240px, 100%);aspect-ratio:576/1080;' : '',
    }, previewIframe);
    previewIframe.style.width = `${nativeW}px`;
    previewIframe.style.height = '1080px';
    const syncPreviewScale = () => {
      const w = previewWrap.clientWidth || (isVideo ? 240 : 500);
      previewIframe.style.transform = `scale(${w / nativeW})`;
    };
    syncPreviewScale();
    if (typeof ResizeObserver !== 'undefined') {
      new ResizeObserver(syncPreviewScale).observe(previewWrap);
    }
    updatePreview();

    cardBox.append(
      el('div', { class: 'col', style: 'gap:6px' },
        el('span', { class: 'muted' }, isVideo ? 'Live Right-Side Card Preview:' : 'Live 16:9 TV Screen Preview:'),
        previewWrap,
      ),
    );

    body.append(cardBox);
  });

  // Footer button: Add card (unified Build Segment button in segment header handles updates cleanly via the Makefile DAG!)
  const actRow = el('div', { class: 'row' });
  actRow.append(
    el('button', {
      type: 'button',
      class: 'btn',
      'data-add-display-card': '1',
      'data-tip': isVideo
        ? 'Add another colorful right-hand side card — multiple side cards spread evenly across the entire video with smooth crossfades!'
        : 'Add another colorful TV display card to show during this audio piece (then click Build Segment at the top to bake into .mp4).',
      onclick: () => {
        const live = getLiveItem();
        const liveCards = getLiveCards();
        liveCards.push(makeDefaultCard(live, liveCards.length));
        if (isVideo && liveCards.length === 1) live.showVideoSideCard = true;
        onMutate(true);
      },
    }, isVideo
      ? (cards.length ? `+ Add Side Card ${cards.length + 1} to Slideshow` : '+ Add First Colorful Side Card')
      : (cards.length ? `+ Add Card ${cards.length + 1} to Slideshow` : '+ Add First Colorful Card')),
  );
  if (hasBuiltBaseMedia && cards.length > 0) {
    actRow.append(
      el('span', { class: 'muted', style: 'font-size:0.9em' }, isVideo
        ? 'Side card changes update instantly on Build Segment (no slow video re-encode) — Movie & USB exports ask whether to bake them in!'
        : 'Any card changes mark this segment Needs Build — click Build Segment at the top for a fast update!'),
    );
  }
  body.append(actRow);
  details.append(body);
  return details;
}
