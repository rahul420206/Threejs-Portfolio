import { Experience, SkillCategory } from './types';
import { Github, Linkedin, Mail, FileText } from 'lucide-react';
import { PROFILE, SKILL_GROUPS, JOBS, EDUCATION_LIST } from './profile';

// The facts live in profile.ts; this file adds what only the UI needs (icons).
export const PERSONAL_INFO = {
  name: PROFILE.name,
  role: PROFILE.role,
  tagline: PROFILE.tagline,
  email: PROFILE.email,
  location: PROFILE.location,
  social: [
    { name: 'GitHub', icon: Github, url: PROFILE.links.github },
    { name: 'LinkedIn', icon: Linkedin, url: PROFILE.links.linkedin },
    { name: 'Email', icon: Mail, url: `mailto:${PROFILE.email}` },
    { name: 'Resume', icon: FileText, url: PROFILE.links.resume },
  ],
};

export const SKILLS: SkillCategory[] = SKILL_GROUPS;
export const EXPERIENCE: Experience[] = JOBS;
export const EDUCATION = EDUCATION_LIST;
