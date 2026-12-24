// Original KuroCat icon artwork. Keep the hand-painted color accents in one
// palette and let single-color controls inherit the color of their button.
const ink = 'var(--farm-icon-ink, #614326)';
const leaf = 'var(--farm-icon-leaf, #8aaa43)';
const leafLight = 'var(--farm-icon-leaf-light, #b7cd6a)';
const leafInk = 'var(--farm-icon-leaf-ink, #4e612a)';
const gold = 'var(--farm-icon-gold, #edaa3b)';
const goldLight = 'var(--farm-icon-gold-light, #ffdc79)';
const cream = 'var(--farm-icon-cream, #fff0ce)';
const clay = 'var(--farm-icon-clay, #c8915a)';
const wood = 'var(--farm-icon-wood, #ad7445)';
const blue = 'var(--farm-icon-blue, #9cbfc6)';

const icons = {
  crate: `<g stroke="${ink}" stroke-width="1.6"><path d="m3 9 13-6 13 6v15l-13 6-13-6Z" fill="#cc873d"/><path d="m3 9 13 6 13-6-13-6Z" fill="#ffe3a0"/><path d="m8 9 8-3.4L24 9l-8 3.5Z" fill="#8c542b"/><path d="M3 9l13 6v15L3 24Z" fill="#eda94d"/><path d="M6 13v8.5l7 3.3m6-8.4 7-3.2m-7 8.3 7-3.2" stroke="#f6c574"/></g>`,
  stall: `<g stroke="${ink}" stroke-width="1.7"><rect x="5" y="13" width="22" height="15" rx="2" fill="${clay}"/><path d="M8 15h16v8H8Z" fill="#b1d1b3"/><path d="M3 12 7 4h18l4 8v3c-1 3-5 3-7 0-1 3-5 3-7 0-1 3-5 3-6 0-2 3-6 2-6 0Z" fill="#ed9966"/><path d="m11 5-2 7h6l1-7m5 0 1 7h5" fill="${cream}" stroke="none"/></g>`,
  friends: `<g stroke="${ink}" stroke-width="1.6"><circle cx="22" cy="11" r="5" fill="${goldLight}"/><path d="M15 26v-3c0-8 14-8 14 0v3Z" fill="${gold}"/><circle cx="11" cy="11.5" r="5.5" fill="${cream}"/><path d="M2 27v-3c0-10 18-10 18 0v3Z" fill="${clay}"/></g>`,
  stats: `<g stroke="${ink}" stroke-width="1.6"><rect x="3" y="18" width="7" height="10" rx="1.5" fill="${clay}"/><rect x="12" y="11" width="7" height="17" rx="1.5" fill="${goldLight}"/><rect x="21" y="4" width="7" height="24" rx="1.5" fill="${leaf}"/></g>`,
  drop: `<g stroke="currentColor" stroke-width="2.4"><path d="M16 3v15m-6-6 6 6 6-6"/><path d="M5 19v7h22v-7" fill="none"/></g>`,
  cat: `
    <path d="M4.7 15.1 6.6 4.5c.2-1 1.2-1.4 2-.8l5.3 4.5a15.5 15.5 0 0 1 4.2 0l5.3-4.5c.8-.6 1.8-.2 2 .8l1.9 10.6c1.3 1.9 1.9 4 1.9 6.2 0 5.1-5.9 7.6-13.2 7.6S2.8 26.4 2.8 21.3c0-2.2.6-4.3 1.9-6.2Z" fill="#464039" stroke="#41332a" stroke-width="1.7"/>
    <path d="M7 11.8 8.1 6l4.2 3.7m7.4 0L23.9 6l1.1 5.8" fill="#be8970"/>
    <path d="M6.2 17.6C8.5 12.9 14.4 10 19.6 10.8" stroke="#6c5d4d" stroke-width="1.2"/>
    <ellipse cx="10.9" cy="19.6" rx="2.55" ry="3.15" fill="${goldLight}"/>
    <ellipse cx="21.1" cy="19.6" rx="2.55" ry="3.15" fill="${goldLight}"/>
    <ellipse cx="11.3" cy="19.6" rx="1.05" ry="1.8" fill="#352b24"/>
    <ellipse cx="20.7" cy="19.6" rx="1.05" ry="1.8" fill="#352b24"/>
    <path d="M14.6 22.7q1.4-.8 2.8 0L16 24.3Zm1.4 1.6q-1.3 2-2.9.7m2.9-.7q1.3 2 2.9.7" fill="#e2a08a" stroke="#e2a08a" stroke-width=".7"/>
    <path d="m3.8 22.6 3 .4m-3 2.2 3 .1m21.4-2.7-3 .4m3 2.2-3 .1" stroke="#bca587" stroke-width=".9"/>`,
  coin: `
    <circle cx="16" cy="16.9" r="12.05" fill="#bd7526" stroke="#865220" stroke-width="1.4"/>
    <circle cx="16" cy="15.05" r="11.45" fill="${gold}" stroke="#945723" stroke-width="1.55"/>
    <circle cx="16" cy="15.05" r="8.55" fill="#f3b848" stroke="${goldLight}" stroke-width="1.55"/>
    <path d="m16 8.9 1.78 3.6 4 .59-2.9 2.8.68 3.98L16 18l-3.56 1.87.68-3.98-2.9-2.8 4-.59Z" fill="${goldLight}" stroke="#b97725" stroke-width="1"/>
    <path d="M8 11.3a9 9 0 0 1 7.8-5.2" stroke="#ffe898" stroke-width="1.05"/>`,
  sprout: `
    <path d="M15.9 26.8v-9.5C15.6 9.3 11.1 6.7 4 7.8c.3 6.3 4.2 11.4 11.9 10.9 1.2-7.6 5.9-11.1 12.1-9.9-.4 5.5-4.1 9.4-11.2 10.3" fill="${leaf}" stroke="${leafInk}" stroke-width="1.8"/>
    <path d="M6.6 10c3.9.3 6.5 2.8 7.7 6.1m11.1-5.4c-3.3 0-6.4 2.5-7.7 5.7" stroke="${leafLight}" stroke-width="1.6"/>
    <path d="M11.8 27h8.2" stroke="${leafInk}" stroke-width="1.5"/>`,
  sun: `
    <path d="M16 2.5v3.1m0 20.8v3.1M2.5 16h3.1m20.8 0h3.1M6.5 6.5l2.2 2.2m14.6 14.6 2.2 2.2m0-19-2.2 2.2M8.7 23.3l-2.2 2.2" stroke="#af6728" stroke-width="2.5"/>
    <circle cx="16" cy="16" r="8.9" fill="${gold}" stroke="#b16b2a" stroke-width="1.55"/>
    <path d="M10 14.3a6.3 6.3 0 0 1 7.7-4.6" stroke="${goldLight}" stroke-width="1.7"/>
    <path d="M18.2 22.6a6.7 6.7 0 0 0 4.3-3.4" stroke="#d68a2d" stroke-width="1.05"/>`,
  breeze: `
    <path d="M4 11h16.5a3.9 3.9 0 1 0-4-4.2M5.5 17h20a3 3 0 1 1-2.9 3.7M4.5 23h10.8a3 3 0 1 1-2.8 4.1" stroke="${leafInk}" stroke-width="2.2"/>
    <path d="M3.1 10.1h13.3M4.4 16.1H19M3.6 22.1h7.7" stroke="${leafLight}" stroke-width="1.25"/>`,
  rain: `
    <path d="M7 18.7a4.5 4.5 0 0 1-1.2-8.9A7.3 7.3 0 0 1 19.4 8a5.4 5.4 0 0 1 4.6 10.7Z" fill="#e7e1d7" stroke="#6b6b62" stroke-width="1.5"/>
    <path d="M8.4 10.4a5.6 5.6 0 0 1 9.1-2.7" stroke="#fffaed" stroke-width="1.6"/>
    <path d="m9.9 22-2 4.7m8.6-4.7-2 4.7m8.6-4.7-2 4.7" stroke="#577a83" stroke-width="2.6"/>
    <path d="m9.5 22.3-1.5 3.5m8.1-3.5-1.5 3.5m8.1-3.5-1.5 3.5" stroke="${blue}" stroke-width="1.15"/>`,
  night: `
    <path d="M15.9 4.8a11.65 11.65 0 1 0 11.7 14.9A11.8 11.8 0 0 1 15.9 4.8Z" fill="#bdaccd" stroke="#6f5d77" stroke-width="1.65"/>
    <path d="M6.9 16a9.4 9.4 0 0 1 6-8.4" stroke="#f0dcdf" stroke-width="1.55"/>
    <path d="m23.2 3 .9 2.75L27 6.7l-2.9.95-.9 2.75-.9-2.75-2.9-.95 2.9-.95Zm4.1 9.25.6 1.65 1.7.6-1.7.6-.6 1.65-.6-1.65-1.7-.6 1.7-.6Z" fill="${goldLight}" stroke="#9c762e" stroke-width=".9"/>`,
  basket: `
    <path d="M9.1 13.5 12.8 7a3.7 3.7 0 0 1 6.4 0l3.7 6.5" stroke="${ink}" stroke-width="4.1"/>
    <path d="M9.1 13.5 12.8 7a3.7 3.7 0 0 1 6.4 0l3.7 6.5" stroke="${goldLight}" stroke-width="2.15"/>
    <path d="M5.5 15.3 8 25.7a2.3 2.3 0 0 0 2.23 1.75h11.54A2.3 2.3 0 0 0 24 25.7l2.5-10.4Z" fill="#e1a449" stroke="#885220" stroke-width="1.55"/>
    <path d="M10.5 20h11m-10 4h9m-8.3-5.5.7 7.4m7.9-7.4-.7 7.4" stroke="#fff0bd" stroke-opacity=".7" stroke-width="1.15"/>
    <rect x="4.1" y="12.3" width="23.8" height="5.2" rx="2.25" fill="#f6ca68" stroke="#925a27" stroke-width="1.45"/>
    <path d="M6.8 13.9h18.4" stroke="#ffe9a7" stroke-width="1"/>`,
  book: `
    <path d="M3.3 5.7c4.3-.9 8.4-.2 12.7 1.7 4.3-1.9 8.4-2.6 12.7-1.7v20.5c-4.8-.2-8.5.3-12.7 1.8-4.2-1.5-7.9-2-12.7-1.8Z" fill="${wood}" stroke="${ink}" stroke-width="1.5"/>
    <path d="M5.7 5c4.4-1 7.1.1 10.3 2.1C19 5.1 22 4 26.3 5v18.7c-4.6-.55-7.4.2-10.3 2.05-3.15-1.9-5.95-2.6-10.3-2.05Z" fill="${cream}" stroke="${ink}" stroke-width="1.4"/>
    <path d="M16 7.2v18.3m-7.7-15c2-.13 3.7.25 5.3 1m-5.3 3.1c2-.1 3.7.3 5.3 1m5.2-4.1c1.6-.75 3.1-1.12 5.2-1m-5.2 5.1c1.6-.72 3.1-1.07 5.2-1" stroke="#c0945e" stroke-width="1.15"/>`,
  water: `
    <path d="M21 15.4c1.65-2.8 7.3-3.7 7.3.9 0 4.1-3.9 6.3-6.7 5" stroke="${leafInk}" stroke-width="2.85"/>
    <path d="M21.8 16.16c1.34-2.07 5.52-2.64 5.52.4 0 2.96-3.06 4.63-5.18 4" stroke="${leafLight}" stroke-width="1.15"/>
    <path d="m10.2 18.1-4.3-4.8-2.25 1.75 6.9 8.05" fill="${leaf}" stroke="${leafInk}" stroke-width="1.65"/>
    <path d="M3.15 12.45c.42-.36 1.3-.55 1.85-.1l1.61 1.33-2.95 2.55-1.23-1.63c-.5-.7.04-1.55.72-2.15Z" fill="${leafLight}" stroke="${leafInk}" stroke-width="1.25"/>
    <path d="M10.25 14.1h12.4l1.25 9.7c.27 2.2-1.8 3.23-4.05 3.23H13.1c-2.25 0-4.15-1.14-3.85-3.25Z" fill="${leaf}" stroke="${leafInk}" stroke-width="1.65"/>
    <ellipse cx="16.45" cy="13.9" rx="6.3" ry="2.55" fill="${leafLight}" stroke="${leafInk}" stroke-width="1.45"/>
    <path d="M12.3 18.2v5.15c0 .92.7 1.4 2 1.4" stroke="#d8e2a0" stroke-width="1.55"/>
    <path d="M3.7 6.7c0 1.55 1.9 2.62 1.9 4.13a1.68 1.68 0 0 1-3.36 0c0-1.52 1.46-2.6 1.46-4.13Z" fill="${blue}" stroke="#63848b" stroke-width=".9"/>`,
  plan: `
    <rect x="5.6" y="7.2" width="20.8" height="19.8" rx="3.3" fill="${cream}" stroke="${ink}" stroke-width="1.8"/>
    <path d="M5.7 13h20.6" stroke="#c09365" stroke-width="1.2"/>
    <path d="M10.4 4.7v5.6m11.2-5.6v5.6" stroke="${ink}" stroke-width="2.45"/>
    <path d="M16 24v-3.2c-.1-3.3-2.14-4.6-5.25-4.45.18 2.74 1.66 4.45 5.25 4.45.6-3.24 2.48-4.4 5.3-4.15-.38 2.6-2.1 4.04-5.3 4.15" fill="${leaf}" stroke="${leafInk}" stroke-width="1.1"/>`,
  hammer: `
    <path d="m14.85 13.4 3.72 3.23-9.85 11.34a2.45 2.45 0 0 1-3.7-3.2Z" fill="${wood}" stroke="${ink}" stroke-width="1.55"/>
    <path d="m13.95 17.05-7.2 8.66" stroke="#e2b27b" stroke-width="1.25"/>
    <path d="m10.6 9.55 4.68-5.14a2.2 2.2 0 0 1 3.1-.17l5.8 5.18 1.43.55 2.26 2.05c.63.55.68 1.5.14 2.12l-3.25 3.62c-.55.63-1.5.68-2.13.13l-2.1-1.87-.66-1.4-5.62-5.04-2.22 1.18Z" fill="#c9b092" stroke="${ink}" stroke-width="1.58"/>
    <path d="m15.6 5.9 1.3-.7 4.8 4.3m3.25 2.15 1.5 1.3" stroke="#f8dfb8" stroke-width="1.3"/>`,
  keyboard: `
    <path d="M5.15 8.35h21.7a2.42 2.42 0 0 1 2.42 2.42v11.8A2.42 2.42 0 0 1 26.85 25H5.15a2.42 2.42 0 0 1-2.42-2.43V10.77a2.42 2.42 0 0 1 2.42-2.42Z" fill="${cream}" stroke="${ink}" stroke-width="1.55"/>
    <path d="M6.6 12.3h2.1m2.95 0h2.1m2.95 0h2.1m2.95 0h2.1M6.6 16.65h2.1m2.95 0h2.1m2.95 0h2.1m2.95 0h3.7M6.6 21.3h2.1m2.95 0h10.3m2.85 0h1.13" stroke="${wood}" stroke-width="1.65"/>`,
  eye: `
    <path d="M3.1 16c3.1-4.6 7.5-7 12.9-7s9.8 2.4 12.9 7c-3.1 4.6-7.5 7-12.9 7s-9.8-2.4-12.9-7Z" stroke="currentColor" stroke-width="2.3"/>
    <circle cx="16" cy="16" r="3.6" fill="currentColor"/>
    <circle cx="17.05" cy="14.9" r=".8" fill="${cream}"/>`,
  soil: `
    <path d="M3.7 23.7c0-2.26 2.1-4.3 5.45-4.45.7-3.15 3.3-5.2 6.05-4.88.92-3.78 5.8-4.47 7.87-1.02 3.55.2 4.66 3 3.52 5.65 2.3 1.4 3.3 3.45 2.1 5.33-2.3 3.7-20 4.45-23.92 1.22-.65-.56-1.07-1.17-1.07-1.85Z" fill="${clay}" stroke="${ink}" stroke-width="1.5"/>
    <path d="M8.5 21.4c2.35-.6 3.94.58 4.4 2.15m4.2-6.4c1.97-.75 3.3.05 4 1.62m1.13 3.2c1.5-.83 3.4-.18 3.93.95" stroke="#edbe87" stroke-width="1.45"/>
    <path d="m11.9 10.7.76-.95m9.85-3.3.5-.9M5 17l-.63-1.06" stroke="${clay}" stroke-width="1.6"/>`,
  category: `
    <path d="M22.15 11.1c-3.9-.8-5.58-3.34-5.1-6.9 3.32.1 5.2 2.2 5.1 6.9.65-3.86 2.65-6.43 6.4-6.37-.05 3.4-2.23 5.85-6.4 6.37Z" fill="${leafLight}" stroke="${leafInk}" stroke-width="1.35"/>
    <path d="M22 11.1c-2.4-2.36-6.5-2.3-8.97.19-2.58 2.58-6.23 9.82-8.5 14.73-.57 1.24.55 2.36 1.78 1.79 4.91-2.27 12.15-5.93 14.72-8.5 2.49-2.49 2.91-5.88.97-8.21Z" fill="#ee9a44" stroke="#955728" stroke-width="1.55"/>
    <path d="m13.55 14.9 2.4 2.4m-5.4 1.8 2.33 2.33m4.43-10.2 2.22 2.21" stroke="#b76d31" stroke-width="1.3"/>
    <path d="M6.7 24.3c1.84-3.85 3.6-7.32 5.6-9.78" stroke="#ffc271" stroke-width="1.2"/>`,
  check: `
    <path d="m6.3 16.6 6.25 6.3 13.2-13.1" stroke="currentColor" stroke-width="3.55"/>`,
  layers: `
    <path d="m16 13.45 12.1 6.9L16 27.3 3.9 20.35Z" fill="#bd884b" stroke="${ink}" stroke-width="1.35"/>
    <path d="m16 8.96 12.1 6.9L16 22.8 3.9 15.86Z" fill="#e8b776" stroke="${ink}" stroke-width="1.35"/>
    <path d="m16 4.5 12.1 6.9L16 18.34 3.9 11.4Z" fill="#f4ce8e" stroke="${ink}" stroke-width="1.45"/>
    <path d="m7.7 11.4 8.3-4.7 8.3 4.7" stroke="#ffe5ad" stroke-width="1.15"/>`,
  back: `
    <path d="m13.8 7.5-8.3 8.5 8.3 8.5m-8-8.5h20.7" stroke="currentColor" stroke-width="2.65"/>`,
  close: `
    <path d="m8.25 8.25 15.5 15.5m0-15.5-15.5 15.5" stroke="currentColor" stroke-width="2.9"/>`,
  lock: `
    <path d="M10.3 13.5v-3.25a5.7 5.7 0 0 1 11.4 0v3.25" stroke="${ink}" stroke-width="2.35"/>
    <rect x="7.4" y="12.35" width="17.2" height="14.5" rx="3.05" fill="${gold}" stroke="${ink}" stroke-width="1.5"/>
    <path d="M9.65 15.45c0-.48.4-.87.87-.87h10.96" stroke="${goldLight}" stroke-width="1.1"/>
    <path d="M16 18a1.76 1.76 0 0 0-.86 3.3v2.3h1.72v-2.3A1.76 1.76 0 0 0 16 18Z" fill="${ink}"/>`,
  chevron: `
    <path d="m8.5 12.3 7.5 7.4 7.5-7.4" stroke="currentColor" stroke-width="2.45"/>`,
  info: `
    <circle cx="16" cy="16" r="10.3" stroke="currentColor" stroke-width="1.8"/>
    <path d="M16 15.4v5.35" stroke="currentColor" stroke-width="2.2"/>
    <circle cx="16" cy="11.7" r="1.24" fill="currentColor"/>`,
  paw: `
    <path d="M16 14.85c2.17 0 3.55 2.18 5.03 3.77 1.6 1.71 3.57 3.4 3.57 5.43 0 2.62-2.7 4.09-5.1 3.1-1.27-.55-2.08-1.1-3.5-1.1s-2.23.55-3.5 1.1c-2.4.99-5.1-.48-5.1-3.1 0-2.03 1.97-3.72 3.57-5.43 1.48-1.59 2.86-3.77 5.03-3.77Z" fill="currentColor"/>
    <ellipse cx="6.65" cy="13.25" rx="2.45" ry="3.3" transform="rotate(-30 6.65 13.25)" fill="currentColor"/>
    <ellipse cx="12.4" cy="8.7" rx="2.45" ry="3.65" transform="rotate(-12 12.4 8.7)" fill="currentColor"/>
    <ellipse cx="19.6" cy="8.7" rx="2.45" ry="3.65" transform="rotate(12 19.6 8.7)" fill="currentColor"/>
    <ellipse cx="25.35" cy="13.25" rx="2.45" ry="3.3" transform="rotate(30 25.35 13.25)" fill="currentColor"/>`,
  hand: `
    <path d="M12.7 20.5 7.4 15.3c-1.65-1.59-3.93 0-3.17 1.91l3.67 7.15c1.29 2.46 3.52 3.67 6.18 3.67h6.76c3.7 0 5.75-2.4 5.75-5.44v-7.08c0-1.56-1.15-2.35-2.4-2.35-.67 0-1.37.35-1.64.9v-.8c0-1.29-1.04-2.21-2.24-2.21-.88 0-1.78.55-2.01 1.36V11.4c0-1.24-.93-2.14-2.18-2.14-.83 0-1.7.55-2 1.38V5.9c0-1.4-1.06-2.42-2.4-2.42-1.4 0-2.46 1-2.46 2.42v11.25" fill="${cream}" stroke="currentColor" stroke-width="1.65"/>
    <path d="M11.15 6.2v9.3m.75 8.5c.71 1.04 1.95 1.33 3.7 1.33" stroke="#e7ba80" stroke-width="1.1"/>`,
};

export type FarmUiIcon = keyof typeof icons;

export function farmUiIcon(name: FarmUiIcon, className = ''): string {
  const extraClass = className.replace(/[^\w\- ]/g, '');
  return `<svg class="kuro-farm-ui-icon${extraClass ? ` ${extraClass}` : ''}" xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 32 32" fill="none" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${icons[name]}</svg>`;
}
