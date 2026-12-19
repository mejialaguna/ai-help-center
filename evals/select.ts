/**
 * `--only <id,id,…>`: run a part of the eval set, to score a few changed
 * cases for cents instead of the whole set. A part says nothing about the
 * rest, so it can neither check nor set a baseline.
 */
export function selectJobs<T extends { id: string }>(
  jobs: T[],
  only: string | null,
): T[] {
  if (only === null) {
    return jobs;
  }
  const wanted = only
    .split(',')
    .map((id) => id.trim())
    .filter((id) => id !== '');
  if (wanted.length === 0) {
    throw new Error('--only needs one or more case ids, split by commas.');
  }
  const unknown = wanted.filter((id) => !jobs.some((job) => job.id === id));
  if (unknown.length > 0) {
    throw new Error(`--only names no such case: ${unknown.join(', ')}`);
  }
  return jobs.filter((job) => wanted.includes(job.id));
}
