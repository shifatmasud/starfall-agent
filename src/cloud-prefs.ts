// Preferences live in encrypted account cloud; localStorage is only a
// first-paint cache so theme/greeting never flash. Guest = cache only.
import { STORAGE_KEYS } from "./storage-keys.ts";
import { sanitizeAiSettings, DEFAULT_AI_SETTINGS, type AiSettings } from "./ai-settings.ts";
export interface CloudPrefs { preferredName:string; themeMode:"system"|"light"|"dark"; voice:string; thinking:string; sounds:boolean; avatarUrl:string; ai:AiSettings; updatedAt:number }
export const DEFAULT_CLOUD_PREFS: CloudPrefs = { preferredName:"", themeMode:"system", voice:"Nika", thinking:"MINIMAL", sounds:true, avatarUrl:"", ai:{...DEFAULT_AI_SETTINGS}, updatedAt:0 };
export function sanitizeCloudPrefs(raw: unknown): CloudPrefs {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string,unknown>;
  return {
    preferredName: String(r.preferredName ?? "").slice(0,60),
    themeMode: r.themeMode==="light"||r.themeMode==="dark" ? r.themeMode : "system",
    voice: String(r.voice ?? "Nika").slice(0,40) || "Nika",
    thinking: ["MINIMAL","LOW","MEDIUM","HIGH"].includes(String(r.thinking)) ? String(r.thinking) : "MINIMAL",
    sounds: r.sounds !== false,
    avatarUrl: /^https:\/\/(lh3\.googleusercontent\.com|avatars\.githubusercontent\.com|www\.gravatar\.com|secure\.gravatar\.com)\//.test(String(r.avatarUrl??"")) ? String(r.avatarUrl).slice(0,500) : "",
    ai: sanitizeAiSettings(r.ai),
    updatedAt: Math.max(0, Number(r.updatedAt ?? 0) || 0),
  };
}
export const mergeCloudPrefs = (local:CloudPrefs, remote:unknown):CloudPrefs => {
  const r=sanitizeCloudPrefs(remote); return r.updatedAt>local.updatedAt ? r : local;
};
const STAMP="starfall.prefsUpdatedAt";
export function readLocalPrefs(): CloudPrefs {
  try { return sanitizeCloudPrefs({
    preferredName: localStorage.getItem(STORAGE_KEYS.preferredName) ?? "",
    themeMode: localStorage.getItem(STORAGE_KEYS.themeMode) ?? "system",
    voice: localStorage.getItem(STORAGE_KEYS.voice) ?? "Nika",
    thinking: localStorage.getItem(STORAGE_KEYS.thinking) ?? "MINIMAL",
    sounds: localStorage.getItem("starfall.sounds") !== "off",
    avatarUrl: localStorage.getItem("starfall.avatarUrl") ?? "",
    ai: JSON.parse(localStorage.getItem("starfall.aiSettings") ?? "null"),
    updatedAt: Number(localStorage.getItem(STAMP) ?? 0) || 0,
  }); } catch { return {...DEFAULT_CLOUD_PREFS}; }
}
export function writeLocalPrefs(p:CloudPrefs): void {
  try {
    localStorage.setItem(STORAGE_KEYS.preferredName,p.preferredName);
    localStorage.setItem(STORAGE_KEYS.themeMode,p.themeMode);
    localStorage.setItem(STORAGE_KEYS.voice,p.voice);
    localStorage.setItem(STORAGE_KEYS.thinking,p.thinking);
    localStorage.setItem("starfall.sounds",p.sounds?"on":"off");
    localStorage.setItem("enableSound",String(p.sounds));
    localStorage.setItem("starfall.avatarUrl",p.avatarUrl);
    localStorage.setItem("starfall.aiSettings",JSON.stringify(p.ai));
    localStorage.setItem(STAMP,String(p.updatedAt));
  } catch {}
}
export function stampLocalPrefs(p:Omit<CloudPrefs,"updatedAt">):CloudPrefs {
  const next={...sanitizeCloudPrefs(p),updatedAt:Date.now()}; writeLocalPrefs(next); return next;
}
