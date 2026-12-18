export const BACKEND_URL = import.meta.env.VITE_API_URL?.trim() || (import.meta.env.DEV ? "http://localhost:8000/api/v1" : "");
