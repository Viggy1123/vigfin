import { useCallback } from 'react';
import { useNavigate } from 'react-router-dom';

/** Previous page of the app, or `home` when this is the first one (going further back would leave the app or do nothing). */
export function useBack(home = '/') {
  const nav = useNavigate();
  return useCallback(() => (history.state?.idx > 0 ? nav(-1) : nav(home, { replace: true })), [nav, home]);
}
