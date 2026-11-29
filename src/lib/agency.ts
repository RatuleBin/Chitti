export type AgencyMemberSeed = {
  name: string;
  phone: string;
  role: string;
  department: string;
  experienceYears: number;
  aiSpecialty: string;
  responsibilities: string;
  sampleTaskTitle?: string;
  sampleTaskDescription?: string;
  sampleTaskPriority?: "low" | "medium" | "high" | "urgent";
};

export const AGENCY_DEPARTMENTS = [
  "Management",
  "Developer Team",
  "Marketing Team",
  "Design Team",
  "Research Team",
  "QA Tester Team",
] as const;

export const AGENCY_TEAM_ROSTER: AgencyMemberSeed[] = [
  {
    name: "Alex",
    phone: "10000000101",
    role: "Agency General Manager",
    department: "Management",
    experienceYears: 15,
    aiSpecialty: "AI Operations, Sprint Orchestration & Delivery Governance",
    responsibilities:
      "Cross-team coordination, sprint planning, resource allocation, client delivery SLAs, and reporting directly to Founder Chitti.",
    sampleTaskTitle: "Run weekly cross-department AI delivery sync",
    sampleTaskDescription: "Align Dev, Design, Marketing, Research, and QA milestones for active client accounts.",
    sampleTaskPriority: "high",
  },
  {
    name: "Sam",
    phone: "10000000102",
    role: "Principal AI Full-Stack Architect",
    department: "Developer Team",
    experienceYears: 15,
    aiSpecialty: "LLM Agents, RAG Pipelines, Next.js & Distributed Cloud Systems",
    responsibilities:
      "System architecture, AI agent backends, scalable APIs, database engineering, and production deployments.",
    sampleTaskTitle: "Optimize multi-agent API latency and production caching",
    sampleTaskDescription: "Harden backend response times and zero-downtime deployment pipelines.",
    sampleTaskPriority: "urgent",
  },
  {
    name: "Leo",
    phone: "10000000103",
    role: "Senior AI Frontend & App Engineer",
    department: "Developer Team",
    experienceYears: 15,
    aiSpecialty: "AI Copilot Interfaces, Real-Time Web Apps & Performance Engineering",
    responsibilities:
      "Interactive React & Next.js interfaces, design-to-code execution, client web portals, and Core Web Vitals.",
    sampleTaskTitle: "Ship interactive client storefront & dashboard components",
    sampleTaskDescription: "Implement ultra-fast responsive views and AI-assisted user flows.",
    sampleTaskPriority: "high",
  },
  {
    name: "Maya",
    phone: "10000000104",
    role: "Head of AI Growth & Performance Marketing",
    department: "Marketing Team",
    experienceYears: 15,
    aiSpecialty: "Predictive Funnel Optimization, AI Ad Creative & Programmatic SEO",
    responsibilities:
      "Paid acquisition, conversion rate optimization, automated growth loops, and client ROI scaling.",
    sampleTaskTitle: "Launch AI-optimized acquisition campaign for Black Star Beauty",
    sampleTaskDescription: "Deploy multi-variant ad copy, conversion tracking, and predictive audience targeting.",
    sampleTaskPriority: "high",
  },
  {
    name: "Zoe",
    phone: "10000000105",
    role: "AI Brand & Content Strategist",
    department: "Marketing Team",
    experienceYears: 15,
    aiSpecialty: "Generative Content Engines, Brand Voice & Lifecycle Automation",
    responsibilities:
      "Brand storytelling, multi-channel content calendars, email/WhatsApp lifecycle flows, and organic authority.",
    sampleTaskTitle: "Build automated Q4 content & retention sequence for client brands",
    sampleTaskDescription: "Draft high-converting brand narratives and scheduled campaign assets.",
    sampleTaskPriority: "medium",
  },
  {
    name: "Mia",
    phone: "10000000106",
    role: "Principal AI Product & UX/UI Designer",
    department: "Design Team",
    experienceYears: 15,
    aiSpecialty: "AI-First UX Systems, Generative Prototyping & Design Tokens",
    responsibilities:
      "End-to-end product UX/UI, scalable Figma design systems, interactive prototypes, and usability excellence.",
    sampleTaskTitle: "Deliver high-conversion checkout & mobile UX kit",
    sampleTaskDescription: "Finalize component tokens and interactive flows ready for Leo and Sam.",
    sampleTaskPriority: "high",
  },
  {
    name: "Kai",
    phone: "10000000107",
    role: "AI Creative & Motion Director",
    department: "Design Team",
    experienceYears: 15,
    aiSpecialty: "Generative Visual Systems, 3D/Motion Craft & Brand Identity",
    responsibilities:
      "Brand identity systems, visual direction, AI-assisted campaign visuals, and micro-interaction motion design.",
    sampleTaskTitle: "Produce hero visual identity & motion assets for Transforming Practice",
    sampleTaskDescription: "Create signature brand visuals and web hero motion Direction.",
    sampleTaskPriority: "medium",
  },
  {
    name: "Max",
    phone: "10000000108",
    role: "Lead AI & Market Intelligence Researcher",
    department: "Research Team",
    experienceYears: 15,
    aiSpecialty: "Foundation Model Benchmarking, Deep Synthesis & Competitive Intelligence",
    responsibilities:
      "AI model evaluation, market & competitor intelligence, user insight synthesis, and strategic R&D briefs.",
    sampleTaskTitle: "Publish AI model benchmark & competitor intelligence brief",
    sampleTaskDescription: "Evaluate reasoning latency, cost efficiency, and market positioning opportunities.",
    sampleTaskPriority: "medium",
  },
  {
    name: "Ivy",
    phone: "10000000109",
    role: "Senior AI User Insights & Data Analyst",
    department: "Research Team",
    experienceYears: 15,
    aiSpecialty: "Behavioral Analytics, AI Sentiment Mining & Conversion Experimentation",
    responsibilities:
      "Quantitative product telemetry, customer interview synthesis, A/B test modeling, and retention insights.",
  },
  {
    name: "Ben",
    phone: "10000000110",
    role: "Principal AI QA & Test Automation Lead",
    department: "QA Tester Team",
    experienceYears: 15,
    aiSpecialty: "Self-Healing E2E Suites, Autonomous Fuzzing & CI Quality Gates",
    responsibilities:
      "Playwright E2E automation, regression pipelines, API contract verification, and zero-defect release sign-off.",
    sampleTaskTitle: "Run full AI-assisted E2E regression & release gate check",
    sampleTaskDescription: "Verify critical user flows, client portals, and API resilience prior to release.",
    sampleTaskPriority: "high",
  },
  {
    name: "Eva",
    phone: "10000000111",
    role: "Senior AI Security, Eval & Reliability Tester",
    department: "QA Tester Team",
    experienceYears: 15,
    aiSpecialty: "LLM Red-Teaming, Hallucination Evals, Load Testing & Security Audits",
    responsibilities:
      "AI output accuracy benchmarks, prompt-injection security testing, stress testing, and edge-case validation.",
  },
];
