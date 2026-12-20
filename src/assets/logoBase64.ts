const QUICKER_AVATAR_GLYPH =
  '<rect x="4" y="4" width="56" height="56" rx="16" fill="url(#g)"/>' +
  '<path d="M21 23C21 20.7909 22.7909 19 25 19H39C41.2091 19 43 20.7909 43 23V43C43 45.2091 41.2091 47 39 47H25C22.7909 47 21 45.2091 21 43V23Z" stroke="#FFFFFF" stroke-width="2.75" stroke-linejoin="round"/>' +
  '<path d="M27 19V17C27 14.2386 29.2386 12 32 12C34.7614 12 37 14.2386 37 17V19" stroke="#FFFFFF" stroke-width="2.75" stroke-linecap="round"/>' +
  '<path d="M33.5 25.5L27.5 34H32L30.5 40.5L36.5 32H32L33.5 25.5Z" fill="#FFFFFF" stroke="#FFFFFF" stroke-width="1.2" stroke-linejoin="round"/>';

export const QUICKER_STORE_LOGO_SVG_DATA_URI =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none">' +
      '<defs><linearGradient id="g" x1="6" y1="6" x2="58" y2="58" gradientUnits="userSpaceOnUse"><stop offset="0%" stop-color="#059669"/><stop offset="100%" stop-color="#047857"/></linearGradient></defs>' +
      QUICKER_AVATAR_GLYPH +
    '</svg>'
  );

/**
 * Theme-aware default avatar — the Quiker logo lockup painted with the current
 * brand theme primary/accent colours, so a user with no uploaded photo still
 * matches the active theme.
 */
export const buildQuikerAvatarDataUri = (primary: string, accent: string): string =>
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none">' +
      `<defs><linearGradient id="g" x1="6" y1="6" x2="58" y2="58" gradientUnits="userSpaceOnUse"><stop offset="0%" stop-color="${primary}"/><stop offset="100%" stop-color="${accent}"/></linearGradient></defs>` +
      QUICKER_AVATAR_GLYPH +
    '</svg>'
  );
