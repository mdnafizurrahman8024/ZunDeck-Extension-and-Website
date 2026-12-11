const academicSample = {
  meta: { isTemplateSample: true },
  identity: {
    fullName: 'Alex Morgan',
    shortName: 'Alex Morgan',
    roleBadge: 'Research Fellow | Environmental Biology',
    institution: 'Northbridge University',
    tagline: 'Researcher focused on biodiversity, field methods, and evidence-led conservation.',
    email: 'alex.morgan@example.org',
    location: { city: 'Edinburgh', country: 'United Kingdom', rawAddress: 'Edinburgh, United Kingdom' }
  },
  links: { personalWebsite: 'https://example.org/' },
  education: [
    {
      degree: 'MSc Environmental Biology',
      institution: 'Northbridge University',
      period: '2022–2024',
      details: 'Thesis: habitat connectivity and pollinator diversity in urban greenspaces.'
    },
    {
      degree: 'BSc Biological Sciences',
      institution: 'Westhaven College',
      period: '2018–2022',
      details: 'Graduated with distinction; dissertation in landscape ecology.'
    }
  ],
  workExperience: [{
    position: 'Research Assistant',
    employer: 'Northbridge Biodiversity Centre',
    location: 'Edinburgh, UK',
    period: '2023–Present',
    summary: 'Designed repeatable field surveys, curated a multi-season dataset, and coordinated research outputs with a five-person team.'
  }],
  languages: [
    { name: 'English', listening: 'C2', reading: 'C2', spokenInteraction: 'C2', spokenProduction: 'C2', writing: 'C2' },
    { name: 'French', listening: 'B2', reading: 'B2', spokenInteraction: 'B1', spokenProduction: 'B1', writing: 'B1' }
  ],
  research: [{
    title: 'Urban Pollinator Networks',
    role: 'Graduate Researcher',
    institution: 'Northbridge Biodiversity Centre',
    period: '2022–2024',
    summary: 'Example study combining transect surveys and habitat mapping to evaluate pollinator diversity across urban green spaces.',
    tags: ['Field ecology', 'Biodiversity', 'Spatial analysis']
  }],
  publications: [{
    title: 'Sample article: Measuring pollinator diversity across connected urban habitats',
    authors: 'A. Morgan et al.',
    year: '2024',
    status: 'Example'
  }],
  projects: [{
    title: 'Open Habitat Survey Toolkit',
    category: 'Research project',
    badge: 'Example project',
    description: 'A reproducible field-survey protocol and analysis notebook for comparing habitat observations across sites.'
  }],
  skills: {
    research: { title: 'Research methods', skills: ['Field survey design', 'Data curation', 'Scientific writing'] },
    digital: { title: 'Digital skills', skills: ['R', 'QGIS', 'Excel'] }
  },
  certifications: [{
    title: 'Good Research Practice',
    issuer: 'Northbridge University',
    date: '2023'
  }],
  leadership: [{
    role: 'Student Research Network Coordinator',
    organization: 'Northbridge University',
    period: '2022–2023',
    description: 'Organized peer-led methods sessions and an annual student symposium.'
  }],
  volunteering: [],
  awards: [{
    title: 'Example Faculty Research Award',
    issuer: 'Northbridge University',
    year: '2024',
    description: 'Illustrative sample entry; replace with a verified achievement.'
  }],
  references: [{
    name: 'Sample Reference',
    designation: 'Research Supervisor',
    institution: 'Northbridge University',
    email: 'reference@example.org'
  }],
  customSections: []
};

const corporateSample = {
  meta: { isTemplateSample: true },
  identity: {
    fullName: 'Jordan Taylor',
    shortName: 'Jordan Taylor',
    roleBadge: 'Operations Project Manager',
    institution: 'Programme Delivery | Process Improvement',
    tagline: 'Cross-functional delivery, operational improvement, and customer-focused execution.',
    email: 'jordan.taylor@example.org',
    location: { city: 'Manchester', country: 'United Kingdom', rawAddress: 'Manchester, United Kingdom' }
  },
  links: { personalWebsite: 'https://example.org/' },
  education: [{
    degree: 'BA Business and Management',
    institution: 'Westhaven University',
    period: '2016–2019',
    details: 'Capstone project in service design and performance measurement.'
  }],
  workExperience: [
    {
      position: 'Operations Project Manager',
      employer: 'Northstar Services',
      location: 'Manchester, UK',
      period: '2022–Present',
      summary: 'Led a six-person process-improvement programme; reduced average case turnaround by 18% and introduced a shared KPI review cadence.'
    },
    {
      position: 'Business Operations Analyst',
      employer: 'Cedar Group',
      location: 'Leeds, UK',
      period: '2019–2022',
      summary: 'Built monthly performance dashboards and mapped customer handoffs, helping teams identify recurring service bottlenecks.'
    }
  ],
  languages: [{ name: 'English', listening: 'C2', reading: 'C2', spokenInteraction: 'C2', spokenProduction: 'C2', writing: 'C2' }],
  research: [],
  publications: [],
  projects: [{
    title: 'Customer Onboarding Redesign',
    category: 'Service improvement',
    badge: 'Example project',
    description: 'Mapped the end-to-end onboarding journey, tested revised handoffs, and documented a repeatable service playbook.'
  }],
  skills: {
    delivery: { title: 'Delivery', skills: ['Project planning', 'Stakeholder management', 'Process mapping'] },
    analytics: { title: 'Tools', skills: ['Excel', 'Power BI', 'Jira'] }
  },
  certifications: [{
    title: 'Project Management Foundations',
    issuer: 'Example Learning Institute',
    date: '2021'
  }],
  leadership: [{
    role: 'Process Improvement Lead',
    organization: 'Northstar Services',
    period: '2023–Present',
    description: 'Facilitates monthly retrospectives and shares practical delivery standards across teams.'
  }],
  volunteering: [],
  awards: [],
  references: [],
  customSections: []
};

const techSample = {
  meta: { isTemplateSample: true },
  identity: {
    fullName: 'Riley Chen',
    shortName: 'Riley Chen',
    roleBadge: 'Software Engineer | Data Platforms',
    institution: 'Backend Systems | Developer Tooling',
    tagline: 'Builds reliable services and data products with measurable user and operational outcomes.',
    email: 'riley.chen@example.org',
    location: { city: 'Dublin', country: 'Ireland', rawAddress: 'Dublin, Ireland' }
  },
  links: { personalWebsite: 'https://example.org/' },
  education: [{
    degree: 'BEng Software Engineering',
    institution: 'Lakeside Institute of Technology',
    period: '2017–2021',
    details: 'Final project: resilient event-processing service with automated test coverage.'
  }],
  workExperience: [{
    position: 'Software Engineer',
    employer: 'Harbor Data Systems',
    location: 'Dublin, Ireland',
    period: '2022–Present',
    summary: 'Delivered API and data-pipeline improvements that reduced scheduled job failures by 30%; introduced service-level dashboards and deployment checks.'
  }],
  languages: [{ name: 'English', listening: 'C2', reading: 'C2', spokenInteraction: 'C2', spokenProduction: 'C2', writing: 'C2' }],
  research: [],
  publications: [],
  projects: [
    {
      title: 'Reliable Event Ingestion Service',
      category: 'Backend engineering',
      badge: 'Example project',
      description: 'A small event-processing service with idempotent writes, retry limits, structured logs, and automated integration tests.'
    },
    {
      title: 'Open Data Quality Dashboard',
      category: 'Data tooling',
      badge: 'Example project',
      description: 'A configurable dashboard that surfaces schema drift, freshness, and validation failures for scheduled data feeds.'
    }
  ],
  skills: {
    languages: { title: 'Languages', skills: ['TypeScript', 'Python', 'SQL'] },
    platforms: { title: 'Platforms', skills: ['Node.js', 'PostgreSQL', 'Docker', 'GitHub Actions'] }
  },
  certifications: [{
    title: 'Cloud Fundamentals',
    issuer: 'Example Cloud Academy',
    date: '2022'
  }],
  leadership: [],
  volunteering: [],
  awards: [],
  references: [],
  customSections: []
};

const samplesByCategory = {
  academic: academicSample,
  corporate: corporateSample,
  tech: techSample
};

export function getCvTemplateSampleProfile(category) {
  return samplesByCategory[category] || academicSample;
}
