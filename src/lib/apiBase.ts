const PRODUCTION_API_BASE =
  'https://yogeshwari-dairy-shop-inventory-system.onrender.com/api/v1';

/**
 * Browser API base.
 *
 * In local dev the app calls same-origin `/api/v1`, and Vite proxies that to
 * the Render API. A direct call from `http://localhost:5173` is rejected by
 * the production CORS allowlist.
 */
export const getApiBaseUrl = (): string => {
  if (import.meta.env.DEV) return '/api/v1';
  return (import.meta.env.VITE_API_BASE_URL || PRODUCTION_API_BASE).replace(/\/$/, '');
};
