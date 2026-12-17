import { supabase } from './supabase';

const BUCKET = 'status-media';

/** Uploads into the signed-in user's own folder and returns the path to store in status_updates.media_path. */
export async function uploadStatusMedia(userId: string, file: File): Promise<string> {
  const ext = file.name.split('.').pop() ?? 'bin';
  const path = `${userId}/${crypto.randomUUID()}.${ext}`;
  const { error } = await supabase.storage.from(BUCKET).upload(path, file, { contentType: file.type });
  if (error) throw error;
  return path;
}

/** The bucket is private, so every view needs a short-lived signed URL (default 1 hour). */
export async function getStatusMediaUrl(path: string, expiresInSeconds = 3600): Promise<string> {
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, expiresInSeconds);
  if (error) throw error;
  return data.signedUrl;
}

/** Signs many paths in one request. Returns a map of path to URL. */
export async function getStatusMediaUrls(paths: string[], expiresInSeconds = 3600): Promise<Record<string, string>> {
  if (!paths.length) return {};
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrls(paths, expiresInSeconds);
  if (error) throw error;
  return Object.fromEntries((data ?? []).filter(d => d.signedUrl && d.path).map(d => [d.path as string, d.signedUrl]));
}
