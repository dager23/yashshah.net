export interface Achievement {
  /** "2026", "2020–23" — omit when the date isn't certain */
  year?: string;
  title: string;
  /** short context line */
  detail?: string;
}

export const achievements: Achievement[] = [
  {
    year: '2024–26',
    title: 'Winner, Innerve Hackathon',
    detail: 'NetApp · three consecutive years',
  },
  {
    year: '2025',
    title: 'Best Intern Award, NetApp',
    detail: 'Intern Showcase, engineering track · May 2025',
  },
  {
    year: '2025',
    title: 'Silver Medalist',
    detail: 'Vellore Institute of Technology',
  },
  {
    year: '2025',
    title: 'Best Outgoing Student',
    detail: 'Vellore Institute of Technology',
  },
  {
    year: '2024',
    title: 'Winner, Strykathon',
    detail:
      'Stryker · segmented surgical tools in video by stacking consecutive ' +
      'frames into the RGB channels to capture motion',
  },
  {
    year: '2023',
    title: 'First place, Smart India Hackathon',
  },
  {
    year: '2023',
    title: 'Outstanding Performance certificate',
    detail: 'Bhabha Atomic Research Centre',
  },
  {
    title: 'Top 100 of 50,000+ teams, Amazon ML Challenge',
  },
  {
    year: '2020–23',
    title: 'Rank 1, three consecutive academic years',
    detail: 'Vellore Institute of Technology',
  },
];
