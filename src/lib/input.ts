/** A keyboard or remote is likely, so the main button should be ready to press. On touch screens it would only show a focus ring. */
export const hasKeys = matchMedia('(hover: hover)').matches;
