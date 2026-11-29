export type AgencyMemberSeed = {
  name: string;
  phone: string;
  role: string;
  department: string;
  experienceYears: number;
  seniorityTier: string;
  aiSpecialty: string;
  aiStack: string;
  keyStrengths: string;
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
    name: "Tanvir Rahman",
    phone: "8801000000101",
    role: "Managing Director & AI Operations Head",
    department: "Management",
    experienceYears: 15,
    seniorityTier: "Executive Partner",
    aiSpecialty: "Multi-Agent PMO, Enterprise Delivery Governance & Autonomous Sprint Orchestration",
    aiStack: "OpenRouter, LangGraph, Linear AI, Notion AI, Predictive SLA Telemetry",
    keyStrengths: "99.4% On-Time Client Delivery · Cross-Dept Unblocking · Executive Stakeholder Alignment",
    responsibilities:
      "Direct right-hand manager to Founder Chitti. Orchestrates resource allocation, sprint velocity, and delivery SLAs across Developer, Marketing, Design, Research, and QA teams.",
    sampleTaskTitle: "Lead executive sprint alignment across all 5 AI departments",
    sampleTaskDescription:
      "Coordinate deliverables, unblock dependencies, and verify milestone readiness for Black Star Beauty and Transforming Practice.",
    sampleTaskPriority: "high",
  },
  {
    name: "Tariq Mahmud",
    phone: "8801000000102",
    role: "Chief AI Systems & Full-Stack Architect",
    department: "Developer Team",
    experienceYears: 15,
    seniorityTier: "Distinguished Fellow",
    aiSpecialty: "Multi-Agent LLM Orchestration, Hybrid RAG Engines, Next.js 16 & Distributed Cloud",
    aiStack: "Next.js, TypeScript, PostgreSQL/pgvector, OpenRouter, Docker, Redis, Edge Workers",
    keyStrengths: "Sub-100ms API Architecture · Autonomous Agent Tooling · Zero-Downtime Infrastructure",
    responsibilities:
      "Leads backend systems, multi-model AI routing, RAG vector pipelines, database scalability, and automated VPS/cloud deployments.",
    sampleTaskTitle: "Ship hybrid vector RAG & multi-model failover engine",
    sampleTaskDescription:
      "Optimize p99 inference latency, deterministic JSON tool-calling, and automated production health gates.",
    sampleTaskPriority: "urgent",
  },
  {
    name: "Rafi Ahmed",
    phone: "8801000000103",
    role: "Principal AI Product & Frontend Engineer",
    department: "Developer Team",
    experienceYears: 15,
    seniorityTier: "Principal Architect",
    aiSpecialty: "Streaming Generative UI, Real-Time WebSockets, React 19 & Core Web Vitals",
    aiStack: "React 19, Tailwind CSS, TypeScript, Vercel AI SDK, Playwright, WebGL",
    keyStrengths: "100/100 Lighthouse Performance · Streaming Copilot UX · Pixel-Accurate Engineering",
    responsibilities:
      "Builds lightning-fast client web applications, streaming AI interfaces, interactive dashboards, and e-commerce conversion flows.",
    sampleTaskTitle: "Deliver ultra-fast interactive storefront & AI concierge UI",
    sampleTaskDescription:
      "Implement sub-second page transitions, optimistic mutations, and responsive mobile interactions.",
    sampleTaskPriority: "high",
  },
  {
    name: "Nabil Chowdhury",
    phone: "8801000000104",
    role: "Principal AI Infrastructure, MLOps & Automation Engineer",
    department: "Developer Team",
    experienceYears: 15,
    seniorityTier: "Principal Architect",
    aiSpecialty: "Autonomous CI/CD, Fine-Tuned Model Serving, Webhook Pipelines & Cloud Security",
    aiStack: "Docker, GitHub Actions, Linux VPS, Cloudflare, Python, FastAPI, OpenTelemetry",
    keyStrengths: "99.99% Uptime SRE · Automated Rollbacks · Secure API & Webhook Gateways",
    responsibilities:
      "Owns DevOps automation, WhatsApp/Gmail integration pipelines, container orchestration, observability, and cloud cost optimization.",
  },
  {
    name: "Farhana Islam",
    phone: "8801000000105",
    role: "VP of AI Growth & Performance Marketing",
    department: "Marketing Team",
    experienceYears: 15,
    seniorityTier: "VP / Practice Lead",
    aiSpecialty: "Predictive ROAS Modeling, Programmatic SEO, AI Ad Creative & Funnel Intelligence",
    aiStack: "Meta Advantage+, Google Performance Max, GA4 BigQuery, Ahrefs AI, Clay",
    keyStrengths: "4.8x Avg Client ROAS · Full-Funnel Attribution · Automated Lead Engines",
    responsibilities:
      "Drives paid acquisition, conversion rate optimization, multi-touch attribution, and scalable revenue growth for agency clients.",
    sampleTaskTitle: "Scale AI-driven ROAS & conversion funnel for Black Star Beauty",
    sampleTaskDescription:
      "Launch multi-variant predictive ad cohorts, server-side conversion tracking, and landing page CRO.",
    sampleTaskPriority: "high",
  },
  {
    name: "Sadia Akter",
    phone: "8801000000106",
    role: "Principal AI Brand, Content & Lifecycle Strategist",
    department: "Marketing Team",
    experienceYears: 15,
    seniorityTier: "Principal Strategist",
    aiSpecialty: "Omnichannel Brand Voice Engines, Lifecycle Retention & Viral Authority Systems",
    aiStack: "Klaviyo AI, HubSpot, Semrush, Custom Brand-Voice LLMs, WhatsApp CRM",
    keyStrengths: "High-Converting Copy Systems · +62% Retention Lift · Executive Thought Leadership",
    responsibilities:
      "Architects brand positioning, editorial authority engines, automated email/WhatsApp retention flows, and product launch campaigns.",
    sampleTaskTitle: "Deploy automated Q4 retention & VIP WhatsApp/email sequence",
    sampleTaskDescription:
      "Craft human-grade brand storytelling and lifecycle triggers across active retainer brands.",
    sampleTaskPriority: "medium",
  },
  {
    name: "Nusrat Jahan",
    phone: "8801000000107",
    role: "VP of AI Product Design & Design Systems",
    department: "Design Team",
    experienceYears: 15,
    seniorityTier: "VP / Design Partner",
    aiSpecialty: "Human-Centered AI UX, Multi-Brand Design Tokens & High-Conversion Product Craft",
    aiStack: "Figma Variables, Framer, Storybook, Design Tokens, Maze AI Usability",
    keyStrengths: "Enterprise Design Systems · Frictionless Checkout UX · WCAG AAA Accessibility",
    responsibilities:
      "Leads product UX architecture, scalable component libraries, interactive Figma prototypes, and seamless design-to-engineering handoff.",
    sampleTaskTitle: "Finalize multi-brand Figma token architecture & mobile UX flows",
    sampleTaskDescription:
      "Deliver interactive component specs and zero-friction user journeys for client portals.",
    sampleTaskPriority: "high",
  },
  {
    name: "Arif Hossain",
    phone: "8801000000108",
    role: "Principal AI Creative, Brand & 3D Motion Director",
    department: "Design Team",
    experienceYears: 15,
    seniorityTier: "Principal Creative Director",
    aiSpecialty: "Generative Visual Pipelines, Interactive 3D/WebGL Motion & Luxury Brand Identity",
    aiStack: "Spline 3D, Rive, After Effects, Midjourney/Flux Studio, Adobe Creative Cloud",
    keyStrengths: "Award-Grade Visual Identity · Micro-Interaction Polish · Bespoke Campaign Art",
    responsibilities:
      "Directs signature brand identities, 3D web hero experiences, motion choreography, and high-impact campaign visuals.",
    sampleTaskTitle: "Craft signature brand identity & interactive motion hero for Transforming Practice",
    sampleTaskDescription:
      "Deliver bespoke typography, color architecture, and smooth interactive Rive/3D assets.",
    sampleTaskPriority: "medium",
  },
  {
    name: "Mahmudul Hasan",
    phone: "8801000000109",
    role: "Chief AI Scientist & Market Intelligence Lead",
    department: "Research Team",
    experienceYears: 15,
    seniorityTier: "Chief Scientist",
    aiSpecialty: "Frontier LLM Benchmarking, Deep Domain Synthesis & Competitive Strategy",
    aiStack: "Python, PyTorch, Perplexity Pro API, Evals Suite, Jupyter, Vector Knowledge Graphs",
    keyStrengths: "Frontier Model Selection · Deep Competitor Moats · High-ROI AI Roadmaps",
    responsibilities:
      "Evaluates emerging AI models, conducts deep market and competitor intelligence, and authors strategic technical briefs for Founder Chitti.",
    sampleTaskTitle: "Publish Q4 frontier LLM cost-latency benchmark & client opportunity brief",
    sampleTaskDescription:
      "Compare reasoning accuracy, token economics, and actionable AI product opportunities for clients.",
    sampleTaskPriority: "medium",
  },
  {
    name: "Tasnim Sultana",
    phone: "8801000000110",
    role: "Principal AI User Research & Behavioral Data Scientist",
    department: "Research Team",
    experienceYears: 15,
    seniorityTier: "Principal Data Scientist",
    aiSpecialty: "Predictive Cohort Modeling, AI Voice-of-Customer Mining & Bayesian Experimentation",
    aiStack: "SQL, Python, PostHog, Mixpanel, Amplitude, Automated Sentiment Pipelines",
    keyStrengths: "Statistical A/B Rigor · Churn Prediction · Actionable Customer Insights",
    responsibilities:
      "Synthesizes user behavior telemetry, conversion funnel drop-offs, customer interviews, and statistically backed product experiments.",
  },
  {
    name: "Kamrul Islam",
    phone: "8801000000111",
    role: "Director of AI Quality Engineering & Autonomous Testing",
    department: "QA Tester Team",
    experienceYears: 15,
    seniorityTier: "Director of QA",
    aiSpecialty: "Self-Healing Playwright Suites, Autonomous Visual/API Regression & CI Release Gates",
    aiStack: "Playwright, TypeScript, k6 Load Testing, Postman/Newman, GitHub Actions CI",
    keyStrengths: "Zero-Defect Production Releases · Full E2E Coverage · Automated Regression Gates",
    responsibilities:
      "Owns end-to-end automated test suites, cross-device compatibility, API contract testing, and strict pre-deployment quality sign-off.",
    sampleTaskTitle: "Execute full self-healing Playwright E2E & load-testing release gate",
    sampleTaskDescription:
      "Validate all critical user journeys, client workflows, and mobile viewports with zero regressions.",
    sampleTaskPriority: "high",
  },
  {
    name: "Maliha Rahman",
    phone: "8801000000112",
    role: "Principal AI Red-Team, Security & Reliability Engineer",
    department: "QA Tester Team",
    experienceYears: 15,
    seniorityTier: "Principal Security QA",
    aiSpecialty: "LLM Red-Teaming, Hallucination & Guardrail Evals, OWASP Security & Chaos Testing",
    aiStack: "Promptfoo, Garak, OWASP ZAP, Burp Suite, Chaos Mesh, Deterministic AI Evals",
    keyStrengths: "Zero Hallucination Guardrails · Prompt-Injection Defense · Enterprise Security Audits",
    responsibilities:
      "Audits AI response accuracy, enforces strict tone/formatting guardrails, runs security penetration tests, and certifies system resilience.",
  },
];
