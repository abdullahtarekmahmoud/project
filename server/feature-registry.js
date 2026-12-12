/**
 * Fresnel V2 capability registry.
 * Status is deliberately evidence-based: "available" means a working path exists,
 * "partial" means a foundation exists but the complete workflow is not delivered,
 * and "planned" means it still needs implementation.
 */
const FEATURES = [
  ["multi-agent-system","Multi-Agent System","AI Intelligence","planned"],
  ["ai-code-reviewer","AI Code Reviewer","AI Intelligence","partial"],
  ["auto-bug-detection","Automatic Bug Detection","AI Intelligence","partial"],
  ["ai-fix-generator","AI Fix Generator","AI Intelligence","partial"],
  ["ai-code-refactoring","AI Code Refactoring","AI Intelligence","planned"],
  ["multi-llm-comparison","Multi-LLM Comparison","AI Intelligence","planned"],
  ["primary-fallback-ai","Primary + Fallback AI","AI Intelligence","partial"],
  ["ai-confidence-score","AI Confidence Score","AI Intelligence","planned"],
  ["unit-testing","Automated Unit Testing","Testing","partial"],
  ["integration-testing","Integration Testing","Testing","planned"],
  ["e2e-testing","End-to-End Testing","Testing","planned"],
  ["visual-regression","Visual Regression Testing","Testing","planned"],
  ["api-testing","API Testing","Testing","planned"],
  ["cross-browser-testing","Cross-Browser Testing","Testing","planned"],
  ["test-coverage","Test Coverage Analysis","Testing","planned"],
  ["automatic-test-repair","Automatic Test Repair","Testing","planned"],
  ["security-audit","Security Audit","Security","partial"],
  ["dependency-vulnerability-scanner","Dependency Vulnerability Scanner","Security","planned"],
  ["owasp-checks","OWASP Security Checks","Security","planned"],
  ["memory-leak-detection","Memory Leak Detection","Security & Runtime","planned"],
  ["bundle-analyzer","Bundle Analyzer","Performance","planned"],
  ["core-web-vitals","Core Web Vitals Monitoring","Performance","partial"],
  ["load-testing","Load Testing","Performance","planned"],
  ["performance-history","Performance History","Performance","partial"],
  ["project-dashboard","Project Dashboard","Project Management","partial"],
  ["historical-audit-reports","Historical Audit Reports","Project Management","partial"],
  ["github-pr-review","GitHub Pull Request Review","DevOps","partial"],
  ["cicd-integration","CI/CD Integration","DevOps","planned"],
  ["automatic-issue-creation","Automatic Issue Creation","DevOps","planned"],
  ["pdf-html-reports","PDF / HTML Reports","Reporting","partial"],
  ["team-collaboration","Team Collaboration","Project Management","planned"],
  ["audit-scheduling","Scheduled Audits","Project Management","planned"],
  ["architecture-analyzer","AI Architecture Analyzer","Code Intelligence","partial"],
  ["technical-debt","Technical Debt Analyzer","Code Intelligence","planned"],
  ["dead-code-detection","Dead Code Detection","Code Intelligence","planned"],
  ["database-performance","Database Performance Audit","Code Intelligence","planned"],
  ["environment-compatibility","Environment Compatibility","DevOps","planned"],
  ["docker-audit","Docker Audit","DevOps","planned"],
  ["cloud-readiness","Cloud Readiness Audit","DevOps","planned"],
  ["documentation-generator","Automatic Documentation Generator","Code Intelligence","planned"]
].map(([id, name, category, status], index) => ({
  id, number: index + 1, name, category, status
}));

export function getFeatureRegistry() {
  const counts = FEATURES.reduce((acc, feature) => {
    acc[feature.status] = (acc[feature.status] || 0) + 1;
    return acc;
  }, {});
  return {
    release: "Fresnel V2",
    total: FEATURES.length,
    counts,
    features: FEATURES.map((feature) => ({ ...feature }))
  };
}
