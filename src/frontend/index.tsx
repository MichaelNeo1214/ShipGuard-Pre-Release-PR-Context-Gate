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
  RiskTier,
  SignalScore,
} from '../types/shipguard';

type LozengeAppearance = 'success' | 'moved' | 'removed';

const getTierAppearance = (tier: RiskTier): LozengeAppearance => {
  if (tier === 'SAFE_TO_SHIP') return 'success';
  if (tier === 'REVIEW_REQUIRED') return 'moved';
  return 'removed';
};

/**
 * Unwraps the Forge bridge invoke response, which can be either the data
 * directly or a { body, metadata } wrapper.
 */
function unwrapResponse<T>(
  response: T | { body: T; metadata?: unknown }
): T {
  if (response && typeof response === 'object' && 'body' in response) {
    return response.body as T;
  }
  return response as T;
}

interface PostReportResponse {
  commentId?: string;
  analysis?: GateAnalysisResult;
  success?: boolean;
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
        setError('Backend tidak mengembalikan hasil analisis ShipGuard.');
        return;
      }
      setAnalysis(data.analysis);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Gagal memuat analisis ShipGuard.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const init = async (): Promise<void> => {
      try {
        const context = await view.getContext();
        const extension = context?.extension as { issue?: { key?: string } } | undefined;
        const detectedKey = extension?.issue?.key;
        if (!detectedKey) {
          setError('Issue key tidak ditemukan dari konteks Jira.');
          setLoading(false);
          return;
        }
        setIssueKey(detectedKey);
        await loadGateAnalysis(detectedKey);
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : 'Gagal membaca konteks Jira.');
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
      const ownerAccountId =
        analysis.evidence.owners[0]?.accountId ??
        analysis.mitigations[0]?.ownerAccountId ??
        '';
      const response = await invoke<ExecuteMitigationOutput>('executeMitigation', {
        parentIssueKey: issueKey,
        ownerAccountId,
        analysis,
      });
      const data = unwrapResponse(response);
      if (data?.subtaskKey) {
        setStatusMessage(`Mitigation subtask dibuat: ${data.subtaskKey}`);
      } else {
        setStatusMessage('Request mitigation subtask terkirim.');
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Gagal membuat mitigation subtask.');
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
      const response = await invoke<PostReportResponse>('postReportToJira', {
        issueKey,
      });
      const data = unwrapResponse(response);
      if (data?.analysis) {
        setAnalysis(data.analysis);
      }
      setStatusMessage(
        data?.commentId
          ? `Audit report diposting (comment ID: ${data.commentId}).`
          : 'Audit report berhasil diposting ke tiket Jira.'
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Gagal memposting audit report.');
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
        const response = await invoke<GetMcpConfigSnippetOutput>('getMcpConfigSnippet');
        const data = unwrapResponse(response);
        if (data?.snippet) {
          setMcpSnippet(data.snippet);
        } else {
          setError('Snippet konfigurasi MCP tidak tersedia.');
          return;
        }
      }
      setShowMcp(true);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Gagal memuat konfigurasi MCP.');
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) {
    return (
      <Box padding="space.200">
        <Inline space="space.100" alignBlock="center">
          <Spinner size="medium" />
          <Text>Menganalisis konteks Teamwork Graph untuk {issueKey || 'tiket ini'}...</Text>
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
            isDisabled={!issueKey}
          >
            Coba Lagi
          </Button>
        </Inline>
      </Stack>
    );
  }

  if (!analysis) {
    return (
      <SectionMessage appearance="warning" title="Data Kosong">
        <Text>Tidak ada hasil analisis untuk tiket ini.</Text>
      </SectionMessage>
    );
  }

  return (
    <Stack space="space.200">
      <Box padding="space.150">
        <Stack space="space.100">
          <Inline space="space.150" alignBlock="center">
            <Heading as="h3">ShipGuard Release Gate</Heading>
            <Lozenge appearance={getTierAppearance(analysis.tier)}>{analysis.tier}</Lozenge>
          </Inline>
          <Text>
            <Text as="strong">Ship Confidence Score:</Text> {analysis.score}/100 ({analysis.issueKey})
          </Text>
          <Text>Diperbarui: {analysis.generatedAt}</Text>
        </Stack>
      </Box>

      {error && (
        <SectionMessage appearance="error" title="Aksi Gagal">
          <Text>{error}</Text>
        </SectionMessage>
      )}

      {statusMessage && (
        <SectionMessage appearance="success" title="Berhasil">
          <Text>{statusMessage}</Text>
        </SectionMessage>
      )}

      <Box padding="space.150">
        <Stack space="space.100">
          <Heading as="h4">Signal Breakdown</Heading>
          {analysis.breakdown.signals.length === 0 ? (
            <Text>Tidak ada pengurangan risiko yang terdeteksi.</Text>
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

          {analysis.evidence.blockers.length === 0 ? (
            <Text>Tidak ada blocking Jira issues yang aktif.</Text>
          ) : (
            analysis.evidence.blockers.map((blocker: BlockingIssue) => (
              <Text key={blocker.issue.key}>
                Blocker ({blocker.direction}):{' '}
                <Link href={blocker.issue.url}>{blocker.issue.key}</Link> — {blocker.issue.summary}{' '}
                [{blocker.issue.status}]
              </Text>
            ))
          )}

          {analysis.evidence.staleAdrs.length === 0 ? (
            <Text>Tidak ada Confluence ADR yang mengalami context drift.</Text>
          ) : (
            analysis.evidence.staleAdrs.map((drift: ContextDriftSignal) => (
              <Text key={drift.page.pageId}>
                Stale ADR: <Link href={drift.page.url}>{drift.page.title}</Link> (ID:{' '}
                {drift.page.pageId}, drift {drift.driftDays} hari)
              </Text>
            ))
          )}

          {analysis.evidence.incidents.length > 0 &&
            analysis.evidence.incidents.map((incident: IncidentTicket) => (
              <Text key={incident.key}>
                Incident {incident.severity}:{' '}
                <Link href={incident.url}>{incident.key}</Link> — {incident.summary} [
                {incident.component}]
              </Text>
            ))}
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
            <Button onClick={() => void handlePostReport()} isDisabled={submitting}>
              Post Audit Report to Jira
            </Button>
            <Button
              onClick={() => void loadGateAnalysis(issueKey)}
              isDisabled={submitting || !issueKey}
            >
              Re-Evaluate Gate
            </Button>
            <Button onClick={() => void handleToggleMcp()} isDisabled={submitting}>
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
              Salin konfigurasi berikut ke IDE kamu dan ganti placeholder token dengan token rahasia
              lokalmu.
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
