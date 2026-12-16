import ForgeReconciler, {
  useProductContext,
  useState,
  useEffect,
  Box,
  Stack,
  Inline,
  Heading,
  Text,
  Lozenge,
  Badge,
  Button,
  SectionMessage,
  Spinner,
  CodeBlock,
  TagGroup,
  Tag,
} from '@forge/react';
import { invoke } from '@forge/bridge';
import {
  GateAnalysisResult,
  RiskTier,
} from '../../types/shipguard';

type AnalysisData = {
  score: number;
  tier: RiskTier;
  signals: Array<{
    signal: string;
    points: number;
    reason: string;
    evidence: string[];
  }>;
  mitigations: Array<{
    step: string;
    ownerAccountId: string;
    jiraKey?: string;
    confluencePageId?: string;
    citation: string;
  }>;
  evidence: {
    blockers: Array<{
      key: string;
      summary: string;
      status: string;
      statusCategory: string;
      direction: string;
      relationship: string;
      url: string;
    }>;
    staleAdrs: Array<{
      pageId: string;
      title: string;
      spaceKey: string;
      url: string;
      driftDays: number;
    }>;
    incidents: Array<{
      key: string;
      summary: string;
      severity: string;
      component: string;
      url: string;
    }>;
    owners: Array<{
      accountId: string;
      displayName: string;
      components: string[];
    }>;
  };
};

function getLozengeColor(tier: RiskTier): 'success' | 'moved' | 'removed' {
  switch (tier) {
    case 'SAFE_TO_SHIP':
      return 'success';
    case 'REVIEW_REQUIRED':
      return 'moved';
    case 'BLOCKED':
      return 'removed';
    default:
      return 'removed';
  }
}

const ShipGuardReleaseGate = () => {
  const { context } = useProductContext();
  const [analysis, setAnalysis] = useState<AnalysisData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [subtaskKey, setSubtaskKey] = useState<string | null>(null);
  const [reportPosted, setReportPosted] = useState(false);
  const [mcpSnippet, setMcpSnippet] = useState<{ snippet: string; endpointUrl: string } | null>(null);

  const issueKey = context?.issue?.key || context?.extension?.issue?.key;

  useEffect(() => {
    const fetchAnalysis = async () => {
      if (!issueKey) {
        setError('No issue key available from Jira context');
        setLoading(false);
        return;
      }
      try {
        setLoading(true);
        setError(null);
        const result = await invoke('getGateAnalysis', { issueKey });
        setAnalysis(result.analysis);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load analysis');
      } finally {
        setLoading(false);
      }
    };

    const fetchMcpSnippet = async () => {
      try {
        const result = await invoke('getMcpConfigSnippet');
        setMcpSnippet(result);
      } catch {
        // Non-critical; snippet will be unavailable
      }
    };

    fetchAnalysis();
    fetchMcpSnippet();
  }, [issueKey]);

  const handleCreateMitigation = async () => {
    if (!analysis || !issueKey) return;
    try {
      const result = await invoke('executeMitigation', {
        parentIssueKey: issueKey,
        ownerAccountId: analysis.evidence.owners[0]?.accountId ?? '',
        analysis: analysis as GateAnalysisResult,
      });
      setSubtaskKey(result.subtaskKey);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create mitigation subtask');
    }
  };

  const handlePostReport = async () => {
    if (!issueKey) return;
    try {
      await invoke('postReportToJira', { issueKey });
      setReportPosted(true);
      setTimeout(() => setReportPosted(false), 5000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to post report to Jira');
    }
  };

  const handleReEvaluate = async () => {
    if (!issueKey) return;
    try {
      setLoading(true);
      setError(null);
      const result = await invoke('getGateAnalysis', { issueKey });
      setAnalysis(result.analysis);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to re-evaluate');
    } finally {
      setLoading(false);
    }
  };

  if (loading) {
    return (
      <Box padding={4}>
        <Spinner />
        <Text>Loading ShipGuard analysis...</Text>
      </Box>
    );
  }

  if (error) {
    return (
      <Box padding={4}>
        <SectionMessage
          primary={error}
          type="error"
          action={{
            content: 'Retry',
            onClick: handleReEvaluate,
          }}
        />
      </Box>
    );
  }

  if (!analysis) {
    return (
      <Box padding={4}>
        <SectionMessage
          primary="Unable to load ShipGuard analysis for this issue."
          type="info"
        />
      </Box>
    );
  }

  const tierColor = getLozengeColor(analysis.tier);

  return (
    <Box padding={4}>
      <Stack space="large">
        {/* Header */}
        <Box border="solid" borderColor="neutral" borderWidth="100" borderRadius="300" padding={4} backgroundColor="neutral50">
          <Stack space="medium">
            <Inline>
              <Heading>ShipGuard Release Gate</Heading>
              <Lozenge color={tierColor} size="large">
                {analysis.tier}
              </Lozenge>
            </Inline>
            <Text>
              Ship Confidence Score: <Badge>{analysis.score} / 100</Badge>
            </Text>
          </Stack>
        </Box>

        {/* Signal Breakdown */}
        <Box border="solid" borderColor="neutral" borderWidth="100" borderRadius="300" padding={4}>
          <Heading level={3}>Risk Signal Breakdown</Heading>
          <Stack space="small">
            {analysis.signals.length > 0 ? (
              analysis.signals.map((signal) => (
                <Inline key={signal.signal}>
                  <Badge>{signal.signal}</Badge>
                  <Text>{signal.reason}</Text>
                  <Text>({signal.points} pts)</Text>
                  {signal.evidence.map((e, i) => (
                    <Text key={i} appearance="subtle">
                      {e}
                    </Text>
                  ))}
                </Inline>
              ))
            ) : (
              <Text>No risk signals detected. All context checks passed.</Text>
            )}
          </Stack>
        </Box>

        {/* Blocking Issues & Context Drift */}
        <Box border="solid" borderColor="neutral" borderWidth="100" borderRadius="300" padding={4}>
          <Heading level={3}>Blocking Issues &amp; Context Drift</Heading>
          <Stack space="small">
            {analysis.evidence.blockers.length > 0 ? (
              <>
                <Text>Upstream blockers:</Text>
                {analysis.evidence.blockers.map((b) => (
                  <Inline key={b.key}>
                    <Text appearance="strong">{b.key}</Text>
                    <Text> - {b.summary}</Text>
                    <Text> ({b.direction})</Text>
                  </Inline>
                ))
              </>
            ) : (
              <Text>No upstream blockers detected.</Text>
            )}
            {analysis.evidence.staleAdrs.length > 0 ? (
              <>
                <Text>Stale ADRs (context drift):</Text>
                {analysis.evidence.staleAdrs.map((a) => (
                  <Inline key={a.pageId}>
                    <Text appearance="strong">{a.pageId}</Text>
                    <Text> - {a.title}</Text>
                    <Text> ({a.driftDays} days stale)</Text>
                  </Inline>
                ))
              </>
            ) : (
              <Text>No stale ADRs detected.</Text>
            )}
          </Stack>
        </Box>

        {/* Action Bar */}
        <Box border="solid" borderColor="neutral" borderWidth="100" borderRadius="300" padding={4}>
          <Heading level={3}>Actions</Heading>
          <Stack direction="horizontal" space="small" wrap>
            <Button text="Create Mitigation Subtask" onClick={handleCreateMitigation} icon="create" appearance="primary" />
            <Button text="Post Audit Report to Jira" onClick={handlePostReport} icon="share" />
            <Button text="Re-Evaluate Gate" onClick={handleReEvaluate} icon="refresh" />
            {subtaskKey && (
              <Text appearance="success">Mitigation subtask created: {subtaskKey}</Text>
            )}
            {reportPosted && (
              <Text appearance="success">Risk audit report posted to Jira.</Text>
            )}
          </Stack>
        </Box>

        {/* MCP Integration */}
        <Box border="solid" borderColor="neutral" borderWidth="100" borderRadius="300" padding={4}>
          <Heading level={3}>IDE MCP Integration</Heading>
          <Text>Copy this config into your IDE (Cursor, VS Code, Claude Code, OpenCode):</Text>
          {mcpSnippet && (
            <CodeBlock language="json" copyable>
              {mcpSnippet.snippet}
            </CodeBlock>
          )}
        </Box>
      </Stack>
    </Box>
  );
};

export const run = () => {
  ForgeReconciler.render(<ShipGuardReleaseGate />);
};

export default ShipGuardReleaseGate;
