import { API_BASE } from "./store";

// Developer Studio API (session-cookie auth, same API base as the store).
async function call(path, opts = {}) {
  let res;
  try {
    res = await fetch(`${API_BASE}${path}`, { credentials: "include", ...opts });
  } catch {
    await new Promise((r) => setTimeout(r, 3000));
    res = await fetch(`${API_BASE}${path}`, { credentials: "include", ...opts });
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.message || `Request failed (${res.status})`), { status: res.status });
  return data;
}

const json = (body) => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

export const fetchDeveloperMe = () => call("/api/store/developer/me");
export const saveDeveloperProfile = (formData) => call("/api/store/developer/profile", { method: "POST", body: formData });
export const fetchMyApps = () => call("/api/store/developer/apps");
export const createSubmission = (app) => call("/api/store/developer/apps", json(app));
export const updateSubmission = (pkg, patch) =>
  call(`/api/store/developer/apps/${encodeURIComponent(pkg)}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(patch) });
export const deleteSubmission = (pkg) =>
  call(`/api/store/developer/apps/${encodeURIComponent(pkg)}`, { method: "DELETE" });
export const uploadDeveloperAsset = (pkg, kind, formData) =>
  call(`/api/store/developer/apps/${encodeURIComponent(pkg)}/${kind}`, { method: "POST", body: formData });
export const initializePremium = () => call("/api/store/developer/payments/initialize", { method: "POST" });
export const verifyPremium = (reference) =>
  call(`/api/store/developer/payments/verify?reference=${encodeURIComponent(reference)}`);
