/* Reactive useTheme hook only. Theme shape/values: src/designTokens.js getComponentTheme. */
import { useEffect, useState } from 'react';
import { getActiveShadeTheme, getComponentTheme, subscribeActiveShadeTheme, type ShadeResolvedTheme } from '../../../designTokens.js';
const themes = { light: getComponentTheme('light'), dark: getComponentTheme('dark') };
export const useTheme = () => {
  const [resolved, setResolved] = useState<ShadeResolvedTheme>(() => getActiveShadeTheme());
  useEffect(() => subscribeActiveShadeTheme(setResolved), []);
  return { theme: themes[resolved] };
};
