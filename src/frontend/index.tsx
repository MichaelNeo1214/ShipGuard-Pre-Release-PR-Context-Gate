import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Box,
  Button,
  CodeBlock,
  Heading,
  Inline,
  Link,
  Lozenge,
  SectionMessage,
  Spinner,
  Stack,
  Text,
} from '@forge/react';
import { invoke, view } from '@forge/bridge';
import type {
  BlockingIssue,
  ContextDriftSignal,
  ExecuteMitigationOutput,
  GateAnalysisResult,
  GetGateAnalysisOutput,
  GetMcpConfigSnippetOutput,
  IncidentTicket,
  MitigationStep,
  PostGateReportToJiraOutput,
  RiskTier,
  SignalScore,
  WorkspaceEntity,
} from '../types/shipguard';

type LozengeAppearance = 'success' | 'moved' | 'removed';

const getTierAppearance = (tier: RiskTier): LozengeAppearance => {
  if (tier === 'SAFE_TO_SHIP') return 'success';
  if (tier === 'REVIEW_REQUIRED') return 'moved';
  return 'removed';
};

const getErrorMessage = (err: unknown, fallback: string): string => {
  const message = err instanceof Error && err.message ? err.message : '';
  return message ? message.slice(0, 300) : fallback;
};

const formatTimestamp = (value: string): string => {
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleString();
};

const isSafeHttpsUrl = (value: string): boolean => {
  if (!value) return false;
  try {
    const parsed = new URL(value);
    return (
      parsed.protocol === 'https:' &&
      !parsed.username &&
      !parsed.password
    );
  } catch {
    return false;
  }
};

/**
 * Unwraps the Forge bridge invoke response, which can be either the data
 * directly or a { body, metadata } wrapper.
 */
function unwrapResponse<T>(response: T | { body: T; metadata?: unknown }): T {
  if (response && typeof response === 'object' && 'body' in response) {
    return (response as { body: T }).body;
  }
  return response as T;
}

const App = (): React.ReactElement => {
  const [issueKey, setIssueKey] = useState<string>('');
  const [analysis, setAnalysis] = useState<GateAnalysisResult | null>(null);
  const [mcpSnippet, setMcpSnippet] = useState<string>('');
  const [showMcp, setShowMcp] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(true);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const loadGateAnalysis = async (targetKey: string): Promise<void> => {
    setLoading(true);
    setError(null);
    setStatusMessage(null);
    try {
      const response = await invoke<GetGateAnalysisOutput>('getGateAnalysis', {
        issueKey: targetKey,
      });
      const data = unwrapResponse(response);
      if (!data?.analysis) {
        setError('ShipGuard did not return a gate analysis.');
        return;
      }
      setAnalysis(data.analysis);
    } catch (err: unknown) {
      setError(getErrorMessage(err, 'Failed to load the ShipGuard gate analysis.'));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const init = async (): Promise<void> => {
      try {
        const context = await view.getContext();
        const extension = context?.extension as
          | { issue?: { key?: string } }
          | undefined;
        const detectedKey = extension?.issue?.key;
        if (!detectedKey) {
          setError('Could not detect the Jira issue key from the panel context.');
          setLoading(false);
          return;
        }
        setIssueKey(detectedKey);
        await loadGateAnalysis(detectedKey);
      } catch (err: unknown) {
        setError(
          getErrorMessage(err, 'Failed to read the Jira issue context.')
        );
        setLoading(false);
      }
    };
    void init();
  }, []);

  const handleCreateMitigation = async (): Promise<void> => {
    if (!analysis || !issueKey) return;
    setSubmitting(true);
    setError(null);
    setStatusMessage(null);
    try {
      const response = await invoke<ExecuteMitigationOutput>(
        'executeMitigation',
        { parentIssueKey: issueKey }
      );
      const data = unwrapResponse(response);
      if (data?.subtaskKey) {
        setStatusMessage(`Mitigation subtask created: ${data.subtaskKey}`);
      } else {
        setStatusMessage('Mitigation subtask request completed.');
      }
    } catch (err: unknown) {
      setError(
        getErrorMessage(err, 'Failed to create the mitigation subtask.')
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handlePostReport = async (): Promise<void> => {
    if (!issueKey) return;
    setSubmitting(true);
    setError(null);
    setStatusMessage(null);
    try {
      const response = await invoke<PostGateReportToJiraOutput>(
        'postReportToJira',
        { issueKey }
      );
      const data = unwrapResponse(response);
      setStatusMessage(
        data?.commentId
          ? `Audit report posted to Jira (comment ID: ${data.commentId}).`
          : 'Audit report posted to Jira.'
      );
    } catch (err: unknown) {
      setError(getErrorMessage(err, 'Failed to post the audit report to Jira.'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleMcp = async (): Promise<void> => {
    if (showMcp) {
      setShowMcp(false);
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      if (!mcpSnippet) {
        const response = await invoke<GetMcpConfigSnippetOutput>(
          'getMcpConfigSnippet'
        );
        const data = unwrapResponse(response);
        if (data?.snippet) {
          setMcpSnippet(data.snippet);
        } else {
          setError('MCP configuration snippet is not available.');
          return;
        }
      }
      setShowMcp(true);
    } catch (err: unknown) {
      setError(
        getErrorMessage(err, 'Failed to load the MCP configuration snippet.')
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <Box padding="space.200">
        <Inline space="space.100" alignBlock="center">
          <Spinner size="medium" />
          <Text>
            Analyzing cross-product context for {issueKey || 'this issue'}...
          </Text>
        </Inline>
      </Box>
    );
  }

  if (error && !analysis) {
    return (
      <Stack space="space.150">
        <SectionMessage appearance="error" title="ShipGuard Error">
          <Text>{error}</Text>
        </SectionMessage>
        <Inline space="space.100">
          <Button
            appearance="primary"
            onClick={() => void loadGateAnalysis(issueKey)}
            isDisabled={!issueKey || loading}
          >
            Try Again
          </Button>
        </Inline>
      </Stack>
    );
  }

  if (!analysis) {
    return (
      <SectionMessage appearance="warning" title="No Gate Result">
        <Text>No gate analysis is available for this issue.</Text>
      </SectionMessage>
    );
  }

  return (
    <Stack space="space.200">
      <Box padding="space.150">
        <Stack space="space.100">
          <Inline space="space.150" alignBlock="center" shouldWrap>
            <Heading as="h3">ShipGuard Release Gate</Heading>
            <Lozenge appearance={getTierAppearance(analysis.tier)}>
              {analysis.tier}
            </Lozenge>
          </Inline>
          <Text>
            <Text as="strong">Ship Confidence Score:</Text> {analysis.score}/100 (
            {analysis.issueKey})
          </Text>
          <Text>
            <Text as="strong">Data source:</Text>{' '}
            {analysis.source === 'mock'
              ? 'Mock demo data (not live tenant state)'
              : 'Live Jira/Confluence data'}
          </Text>
          <Text>Evaluated: {formatTimestamp(analysis.generatedAt)}</Text>
        </Stack>
      </Box>

      {error && (
        <SectionMessage appearance="error" title="Action Failed">
          <Text>{error}</Text>
        </SectionMessage>
      )}

      {statusMessage && (
        <SectionMessage appearance="success" title="Success">
          <Text>{statusMessage}</Text>
        </SectionMessage>
      )}

      <Box padding="space.150">
        <Stack space="space.100">
          <Heading as="h4">Risk Signals</Heading>
          {analysis.breakdown.signals.length === 0 ? (
            <Text>No risk deductions were detected.</Text>
          ) : (
            analysis.breakdown.signals.map((signal: SignalScore, idx: number) => (
              <Stack key={`${signal.signal}-${idx}`} space="space.050">
                <Text>
                  <Text as="strong">
                    {signal.signal} ({signal.points} pts):
                  </Text>{' '}
                  {signal.reason}
                </Text>
                {signal.evidence.map((item: string, eIdx: number) => (
                  <Text key={`${signal.signal}-ev-${eIdx}`}>- {item}</Text>
                ))}
              </Stack>
            ))
          )}
        </Stack>
      </Box>

      <Box padding="space.150">
        <Stack space="space.100">
          <Heading as="h4">Blocking Issues &amp; Context Drift</Heading>

          {analysis.evidence.blockers.filter(
            (blocker: BlockingIssue) =>
              blocker.issue.statusCategory !== 'Done'
          ).length === 0 ? (
            <Text>No active blocking Jira issues.</Text>
          ) : (
            analysis.evidence.blockers
              .filter(
                (blocker: BlockingIssue) =>
                  blocker.issue.statusCategory !== 'Done'
              )
              .map((blocker: BlockingIssue) => (
                <Text key={`${blocker.direction}-${blocker.issue.key}`}>
                  Blocker ({blocker.direction}):{' '}
                  {isSafeHttpsUrl(blocker.issue.url) ? (
                    <Link href={blocker.issue.url}>{blocker.issue.key}</Link>
                  ) : (
                    blocker.issue.key
                  )}{' '}
                  — {blocker.issue.summary} [{blocker.issue.status}]
                </Text>
              ))
          )}

          {analysis.evidence.staleAdrs.length === 0 ? (
            <Text>No stale Confluence ADRs detected.</Text>
          ) : (
            analysis.evidence.staleAdrs.map((drift: ContextDriftSignal) => (
              <Text key={drift.page.pageId}>
                Stale ADR:{' '}
                {isSafeHttpsUrl(drift.page.url) ? (
                  <Link href={drift.page.url}>{drift.page.title}</Link>
                ) : (
                  drift.page.title
                )}{' '}
                (page ID {drift.page.pageId}, drift {drift.driftDays} days)
              </Text>
            ))
          )}

          {analysis.evidence.incidents.length === 0 ? (
            <Text>No recent P1/P2 component incidents.</Text>
          ) : (
            analysis.evidence.incidents.map((incident: IncidentTicket) => (
              <Text key={incident.key}>
                Incident {incident.severity}:{' '}
                {isSafeHttpsUrl(incident.url) ? (
                  <Link href={incident.url}>{incident.key}</Link>
                ) : (
                  incident.key
                )}{' '}
                — {incident.summary} [{incident.component}]
              </Text>
            ))
          )}

          {analysis.evidence.owners.length > 0 && (
            <Text>
              Component owner:{' '}
              {analysis.evidence.owners
                .map(
                  (owner) =>
                    `${owner.displayName} (${owner.components.join(', ')})`
                )
                .join('; ')}
            </Text>
          )}
        </Stack>
      </Box>

      {analysis.mitigations.length > 0 && (
        <Box padding="space.150">
          <Stack space="space.050">
            <Heading as="h4">Recommended Mitigations</Heading>
            {analysis.mitigations.map((item: MitigationStep, idx: number) => (
              <Text key={`mit-${idx}`}>
                - {item.step} (Owner: {item.ownerAccountId} | Ref: {item.citation})
              </Text>
            ))}
          </Stack>
        </Box>
      )}

      {analysis.evidence.workspaceEntities &&
        analysis.evidence.workspaceEntities.length > 0 && (
          <Box padding="space.150">
            <Stack space="space.100">
              <Heading as="h4">Connected Context ({analysis.evidence.workspaceEntities.length} entities)</Heading>
              <Text>
                Linked Jira, Confluence, and owner nodes in the seeded mock workspace.
              </Text>
              {analysis.evidence.workspaceEntities.map(
                (entity: WorkspaceEntity, idx: number) => (
                  <Stack key={`entity-${entity.kind}-${entity.ref}-${idx}`} space="space.050">
                    <Text>
                      <Text as="strong">{entity.label}:</Text> {entity.detail}
                    </Text>
                    {isSafeHttpsUrl(entity.url) && (
                      <Link href={entity.url}>Open entity</Link>
                    )}
                  </Stack>
                )
              )}
            </Stack>
          </Box>
        )}

      <Box padding="space.150">
        <Stack space="space.100">
          <Heading as="h4">Actions</Heading>
          <Inline space="space.100" shouldWrap>
            <Button
              appearance="primary"
              onClick={() => void handleCreateMitigation()}
              isDisabled={submitting}
            >
              Create Mitigation Subtask
            </Button>
            <Button
              onClick={() => void handlePostReport()}
              isDisabled={submitting}
            >
              Post Audit Report to Jira
            </Button>
            <Button
              onClick={() => void loadGateAnalysis(issueKey)}
              isDisabled={submitting || loading || !issueKey}
            >
              Re-Evaluate Gate
            </Button>
            <Button
              onClick={() => void handleToggleMcp()}
              isDisabled={submitting}
            >
              {showMcp ? 'Hide IDE MCP Config' : 'Show IDE MCP Config'}
            </Button>
          </Inline>
        </Stack>
      </Box>

      {showMcp && mcpSnippet && (
        <Box padding="space.150">
          <Stack space="space.100">
            <Heading as="h4">IDE MCP Integration (mcp.json)</Heading>
            <Text>
              Copy this HTTP MCP configuration into your IDE and replace the
              bearer token placeholder with your local secret. The panel never
              exposes the live token.
            </Text>
            <CodeBlock language="json" text={mcpSnippet} />
          </Stack>
        </Box>
      )}
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
