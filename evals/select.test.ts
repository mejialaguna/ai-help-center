import { selectJobs } from './select';

const jobs = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];

describe('selectJobs', () => {
  it('runs the whole set without --only', () => {
    expect(selectJobs(jobs, null)).toEqual(jobs);
  });

  it('runs only the named cases, in set order', () => {
    expect(selectJobs(jobs, ' c, a ')).toEqual([{ id: 'a' }, { id: 'c' }]);
  });

  it('refuses an unknown or empty list, so a typo costs nothing', () => {
    expect(() => selectJobs(jobs, 'a,x')).toThrow(
      '--only names no such case: x',
    );
    expect(() => selectJobs(jobs, ' , ')).toThrow('--only needs one or more');
  });
});
