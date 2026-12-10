import { supabase } from "@/lib/supabaseClient";

export async function logWatchedMovieOnToday(movieId: string) {
  const now = new Date();
  const today = [
    now.getFullYear(),
    String(now.getMonth() + 1).padStart(2, "0"),
    String(now.getDate()).padStart(2, "0"),
  ].join("-");

  const { data: { session }, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) return sessionError;
  if (!session) return new Error("Sign in to add the movie to your planner.");

  const { data: existing, error: lookupError } = await supabase
    .from("content_sessions")
    .select("id")
    .eq("user_id", session.user.id)
    .eq("movie_tracker_id", movieId)
    .eq("scheduled_for", today)
    .limit(1);

  if (lookupError) return lookupError;
  if (existing?.length) return null;

  const { error } = await supabase.from("content_sessions").insert({
    user_id: session.user.id,
    movie_tracker_id: movieId,
    content_item_id: null,
    scheduled_for: today,
    window_kind: null,
    window_start: null,
    status: "done",
    completed_at: now.toISOString(),
  });
  return error;
}
