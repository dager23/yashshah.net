export interface ToolkitGroup {
  label: string;
  items: string[];
}

/**
 * The résumé's skills block, group for group. Rendered as plain mono lines — no bars,
 * no ratings. Nothing belongs here that is not on the résumé at /resume.pdf: the old
 * list carried "Blockchain", which was on neither version of it.
 */
export const toolkit: ToolkitGroup[] = [
  {
    label: 'Languages',
    items: ['Go', 'Python', 'C++', 'Java', 'C', 'JavaScript', 'R'],
  },
  {
    label: 'Systems',
    items: [
      'Linux',
      'Docker',
      'VMware vSphere',
      'NetApp ONTAP',
      'REST APIs',
      'CI/CD',
      'Git',
    ],
  },
  {
    label: 'AI',
    items: ['AI agents', 'MCP', 'LLMs', 'NLP'],
  },
  {
    label: 'ML',
    items: [
      'Deep learning',
      'Computer vision',
      'Transfer learning',
      'AutoML',
      'ML-Ops',
      'Predictive modelling',
    ],
  },
  {
    label: 'Data',
    items: ['Spark', 'Kafka', 'Flink', 'Hadoop', 'MongoDB', 'MySQL', 'Cassandra'],
  },
  {
    label: 'Cloud & BI',
    items: ['Microsoft Azure', 'AWS', 'Tableau', 'Power BI'],
  },
];
