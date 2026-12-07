// Single source of truth for everything the site says about Rahul.
// Plain data only (no React, no icons) so the page, the in-page assistant and the optional
// serverless AI function (netlify/functions/ask.mts) all answer from the same facts.

export const PROFILE = {
  name: 'Rahul Matta',
  role: 'Full-Stack & AI Engineer',
  tagline: 'I build AI products end to end: from LLM extraction pipelines to the cloud infrastructure and releases they ship on.',
  email: '420206@student.nitandhra.ac.in',
  location: 'India (IST)',
  links: {
    github: 'https://github.com/rahul420206',
    linkedin: 'https://linkedin.com/in/rahul-matta-a42585200/',
    resume: 'https://drive.google.com/file/d/1ytg8Qm2kMZ2_iNlhw0-3m_Po19yupGB5/view',
    xtract: 'https://marketplace.microsoft.com/en-us/product/synapx.xtract_azure_app',
  },
  availability: 'Open to collaborations, freelance work and conversations about interesting roles.',
};

export interface SkillGroup { title: string; skills: string[] }

export const SKILL_GROUPS: SkillGroup[] = [
  {
    title: 'AI & LLM Engineering',
    skills: ['Azure OpenAI', 'Azure AI Foundry', 'Azure AI Content Understanding', 'Claude & MCP', 'LLM Document Extraction', 'RAG', 'AI Gateways', 'Machine Learning'],
  },
  {
    title: 'Frontend',
    skills: ['React.js', 'TypeScript', 'JavaScript (ES6+)', 'Redux', 'Tailwind CSS', 'Material UI', 'Three.js', 'HTML5/CSS3'],
  },
  {
    title: 'Backend & APIs',
    skills: ['Python', 'FastAPI', '.NET 8 / C#', 'Node.js', 'Express.js', 'Flask', 'Spring Boot', 'Laravel', 'REST & OpenAPI', 'OAuth 2.0'],
  },
  {
    title: 'Cloud, DevOps & Data',
    skills: ['Azure Container Apps', 'Azure SQL', 'Entra ID', 'Terraform', 'Bicep', 'GitHub Actions', 'Docker', 'AWS', 'PostgreSQL', 'MongoDB', 'Selenium', 'Agile/Scrum'],
  },
];

export interface Job { company: string; role: string; period: string; description: string[]; technologies: string[]; link?: { label: string; url: string } }

export const JOBS: Job[] = [
  {
    company: 'Synapx',
    role: 'Junior Software Engineer · Product Team',
    period: 'Dec 2025 – Present',
    description: [
      "Full-stack and DevOps engineer, and release owner, for Xtract: Synapx's AI document-extraction product (an Outlook add-in and web app), now live on Microsoft Marketplace.",
      'Built LLM-generated extraction templates, a hybrid Azure AI Content Understanding + LLM pipeline for line items with confidence scoring, approvals and role-based access, webhooks, SFTP and SQL outputs, ERP connectors (Business Central, NetSuite, Boomi) and a versioned public REST API with an OpenAPI spec.',
      'Packaged the product as an Azure Managed Application that passed Microsoft Marketplace validation, moved CI/CD to GitHub Actions with a build-once, promote-everywhere release flow, and set up infrastructure as code (Terraform, Bicep), production alerting and rehearsed database restores.',
      "Leading the deployment and ERP integration of a white-labelled rollout for a multinational distributor: purchase orders that arrive by email are extracted and posted straight into the client's ERP.",
      'Also evaluating AI gateways for multi-model routing and cost tracking, and building Claude (MCP) connectors that let AI agents run back-office workflows.',
    ],
    technologies: ['Python', 'React', 'TypeScript', '.NET 8', 'Azure OpenAI', 'AI Foundry', 'Container Apps', 'Azure SQL', 'Entra ID', 'Terraform', 'Bicep', 'GitHub Actions', 'Claude / MCP'],
    link: { label: 'Xtract on Microsoft Marketplace', url: PROFILE.links.xtract },
  },
  {
    company: 'Codetru',
    role: 'Software Intern',
    period: 'Apr 2025 – Nov 2025',
    description: [
      'Front-end development and production support for enterprise platforms (Surf, a US payroll platform, and Japfu, a workforce-management suite).',
      'Improved UI responsiveness with React, TypeScript, Redux and MUI, and implemented Google/Microsoft OAuth 2.0 sign-in.',
      'Handled API integrations and debugged performance issues in an Agile team.',
    ],
    technologies: ['React', 'TypeScript', 'Redux', 'MUI', 'OAuth 2.0'],
  },
  {
    company: 'Adiquity Technologies',
    role: 'Full Stack Developer Intern',
    period: 'May 2024 – Nov 2024',
    description: [
      'Developed and optimised backend APIs using Flask and Laravel, reducing response time by 25%.',
      'Ran automation and regression testing to catch critical bugs.',
      'Collaborated on feature scalability, code reviews and security improvements.',
    ],
    technologies: ['Flask', 'Laravel', 'Python', 'Automation Testing'],
  },
];

export const EDUCATION_LIST = [
  {
    degree: 'B.Tech in Computer Science & Engineering',
    school: 'National Institute of Technology (NIT), Andhra Pradesh',
    period: 'Aug 2020 – May 2024',
    description: 'Strong foundations in Data Structures, Algorithms, Machine Learning, and Full Stack Development.',
  },
];

// Add a `url` (e.g. the Credly badge link) to make a certification clickable.
// `code` is the exam passed for it.
export const CERTIFICATIONS: { name: string; issuer: string; date: string; code?: string; url?: string }[] = [
  { name: 'Claude Certified Architect – Professional', issuer: 'Anthropic', date: 'Nov 2026', code: 'CCAR-P' },
  { name: 'Claude Certified Developer – Foundations', issuer: 'Anthropic', date: 'Nov 2026', code: 'CCDV-F' },
  { name: 'Claude Certified Associate – Foundations', issuer: 'Anthropic', date: 'Nov 2026', code: 'CCAO-F' },
  { name: 'Claude Certified Architect – Foundations', issuer: 'Anthropic', date: 'Sep 2026', code: 'CCAR-F' },
  { name: 'SQL AI Developer Associate', issuer: 'Microsoft', date: 'Aug 2026' },
  { name: 'Azure AI Engineer Associate', issuer: 'Microsoft', date: 'Jun 2026', code: 'AI-102' },
  { name: 'GitHub Foundations', issuer: 'GitHub', date: 'Jun 2026', code: 'GH-900' },
  { name: 'Azure Fundamentals', issuer: 'Microsoft', date: 'Jun 2026', code: 'AZ-900' },
  { name: 'Azure AI Fundamentals', issuer: 'Microsoft', date: 'Jun 2026', code: 'AI-901' },
];

export interface ProjectInfo {
  title: string;
  description: string;
  tags: string[];
  icon: 'brain' | 'database' | 'server' | 'scan' | 'gamepad';
  accent: string;
  links: { demo?: string; repo?: string; play?: boolean; marketplace?: string };
  badge?: string;
}

export const FEATURED_PROJECTS: ProjectInfo[] = [
  {
    title: 'Xtract: AI Document Extraction',
    description: 'Work project at Synapx. Turns invoices, purchase orders and other documents into structured data with LLMs and Azure AI Content Understanding, then delivers it to ERPs, SQL, SFTP or webhooks. I own the full stack, the CI/CD and the Marketplace release.',
    tags: ['Azure OpenAI', 'Python', 'React', '.NET 8', 'Terraform'],
    icon: 'scan',
    accent: 'text-cyan-400',
    links: { marketplace: PROFILE.links.xtract },
    badge: 'Live on Microsoft Marketplace',
  },
  {
    title: 'PERIHELION (the game on this site)',
    description: 'A voiced 3D space-pursuit game built from scratch in Three.js: chase a traitor through asteroid fields across three star systems with GTA V-style jet controls and a follow camera, plus cutscenes, recorded voice-overs, talking hologram portraits, NASA spacecraft models, an HDR bloom pipeline, and gamepad and touch support.',
    tags: ['Three.js', 'WebGL', 'TypeScript', 'Web Audio'],
    icon: 'gamepad',
    accent: 'text-fuchsia-400',
    links: { play: true },
    badge: 'Press G to play',
  },
  {
    title: 'AutoClaim AI Agent',
    description: 'Autonomous FNOL (First Notice of Loss) extraction system. Uses Gemini LLM to parse raw text/PDFs, validate mandatory fields, and automatically route insurance claims based on policy rules.',
    tags: ['TypeScript', 'Gemini AI', 'React', 'Enterprise Logic'],
    icon: 'brain',
    accent: 'text-purple-400',
    links: { demo: 'https://synapx-assignment.vercel.app', repo: 'https://github.com/rahul420206/Synapx-Assignment' },
  },
  {
    title: 'RFP Manager (GenAI)',
    description: 'Full-stack AI system that parses incoming emails via IMAP, uses GenAI to extract proposal details, and manages vendor bids. Features real SMTP email automation and PostgreSQL storage.',
    tags: ['Node.js', 'PostgreSQL', 'IMAP/SMTP', 'AI Agents'],
    icon: 'database',
    accent: 'text-blue-400',
    links: { repo: 'https://github.com/rahul420206/RFP-Manager' },
  },
  {
    title: 'Project & Task System',
    description: 'Enterprise-grade management system built with Spring Boot and Oracle DB. Features cascading task deletion, strict schema validation, and project export capabilities.',
    tags: ['Java Spring Boot', 'Oracle DB', 'React', 'Hibernate'],
    icon: 'server',
    accent: 'text-green-400',
    links: { repo: 'https://github.com/rahul420206/Project-and-Task-Management-System' },
  },
  {
    title: 'LLM-Based RAG Search',
    description: 'Retrieval-Augmented Generation system. Scrapes real-time web data, processes context, and feeds it to an LLM to generate accurate, cited answers via a Streamlit interface.',
    tags: ['Python', 'LangChain', 'Flask', 'RAG'],
    icon: 'brain',
    accent: 'text-pink-400',
    links: { repo: 'https://github.com/rahul420206/LLM-based-RAG-Search' },
  },
];

export const RESEARCH = {
  title: 'Influence Maximization in Social Networks',
  description: 'Deep dive into Graph Theory and Network Analysis. Implemented and optimized Greedy, CELF, and CELF++ algorithms to find influential nodes 300x faster than traditional methods.',
  tags: ['Python', 'Graph Theory', 'Algorithms', 'NetworkX'],
  link: 'https://github.com/rahul420206/Self-Aware-Fairness-Influence-Maximization/blob/main/Final%20Report.pdf',
};

export const SITE_TECH = 'React 19, TypeScript and Vite, with Three.js (react-three-fiber) for the starfield and a hand-written Three.js engine for the game. It runs entirely on free hosting.';

/** Plain-text briefing used as the AI model's only source of truth */
export function profileBriefing() {
  const lines = [
    `Name: ${PROFILE.name}. ${PROFILE.role}. Based in ${PROFILE.location}.`,
    `Summary: ${PROFILE.tagline}`,
    `Availability: ${PROFILE.availability}`,
    `Contact: email ${PROFILE.email}; LinkedIn ${PROFILE.links.linkedin}; GitHub ${PROFILE.links.github}; or the contact form on this site.`,
    '',
    'Experience:',
    ...JOBS.map(j => `- ${j.role} at ${j.company} (${j.period}). ${j.description.join(' ')} Tech: ${j.technologies.join(', ')}.`),
    '',
    'Education:',
    ...EDUCATION_LIST.map(e => `- ${e.degree}, ${e.school} (${e.period}).`),
    '',
    'Certifications:',
    ...CERTIFICATIONS.map(c => `- ${c.name} (${c.issuer}${c.code ? `, exam ${c.code}` : ''}, ${c.date}).`),
    '',
    'Skills:',
    ...SKILL_GROUPS.map(g => `- ${g.title}: ${g.skills.join(', ')}.`),
    '',
    'Projects:',
    ...FEATURED_PROJECTS.map(p => `- ${p.title}: ${p.description}${p.links.marketplace ? ` Microsoft Marketplace listing: ${p.links.marketplace}` : ''}`),
    `- ${RESEARCH.title}: ${RESEARCH.description}`,
    '',
    `This website: ${SITE_TECH}`,
  ];
  return lines.join('\n');
}
