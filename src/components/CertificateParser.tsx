import { useRef, useState } from 'react'
import { useFileDrop } from '../hooks/useFileDrop'
import {
  chainLinks,
  daysUntil,
  formatDate,
  formatDuration,
  matchesHostname,
  parseCertificateInput,
  readCertificateFile,
  validityState,
  type CertExtension,
  type CertificateInfo,
  type CsrInfo,
  type GeneralName,
  type ParsedCertificateInput,
  type PublicKeyInfo,
} from '../utils/certificate'

function ValidityBadge({ cert }: { cert: CertificateInfo }) {
  const state = validityState(cert)
  if (state === 'expired') {
    const days = cert.notAfter ? Math.abs(daysUntil(cert.notAfter)) : 0
    return <span className="badge badge-red">EXPIRED {days}D AGO</span>
  }
  if (state === 'not-yet-valid') return <span className="badge badge-amber">NOT YET VALID</span>
  if (state === 'unknown') return <span className="badge badge-amber">DATES UNREADABLE</span>
  const days = cert.notAfter ? daysUntil(cert.notAfter) : 0
  if (days <= 30) return <span className="badge badge-amber">EXPIRES IN {days}D</span>
  return <span className="badge badge-green">VALID · {days}D LEFT</span>
}

function NameTable({ name }: { name: CertificateInfo['subject'] }) {
  if (name.components.length === 0) {
    return <p style={{ fontSize: 13, color: 'var(--text)' }}>Empty name</p>
  }
  return (
    <table className="claim-table">
      <thead>
        <tr>
          <th>Field</th>
          <th>Value</th>
          <th>Description</th>
        </tr>
      </thead>
      <tbody>
        {name.components.map((c, i) => (
          <tr key={`${c.oid}-${i}`}>
            <td className="claim-name" title={c.oid}>
              {c.type}
              {c.multiValued && (
                <span
                  className="badge badge-cyan"
                  style={{ marginLeft: 6 }}
                  title="Shares one RDN with another attribute (joined by + in the DN)"
                >
                  +
                </span>
              )}
            </td>
            <td className="claim-value">{c.value}</td>
            <td className="claim-description">{c.description || '—'}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function SanCard({ names, title }: { names: GeneralName[]; title: string }) {
  if (names.length === 0) return null
  return (
    <div className="section-card">
      <div className="card-header">
        <h3 style={{ color: 'var(--green)' }}>{title}</h3>
        <span className="badge badge-green">{names.length} NAMES</span>
      </div>
      <div className="card-body">
        <div className="saml-attributes">
          {names.map((n, i) => (
            <div className="saml-attr-row" key={`${n.type}-${n.value}-${i}`}>
              <span className="saml-attr-name" style={{ minWidth: 90 }}>{n.type}</span>
              <span className="saml-attr-value">{n.value}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

function PublicKeyCard({ publicKey }: { publicKey: PublicKeyInfo }) {
  return (
    <div className="section-card">
      <div className="card-header">
        <h3 style={{ color: 'var(--accent)' }}>Public Key</h3>
        <span className="badge badge-blue">{publicKey.algorithm}</span>
        {publicKey.bits && <span className="badge badge-cyan">{publicKey.bits} BITS</span>}
      </div>
      <div className="card-body">
        <div className="info-grid">
          <div className="info-item">
            <span className="info-label">Algorithm</span>
            <span className="info-value" title={publicKey.algorithmOid}>
              {publicKey.algorithm} ({publicKey.algorithmOid})
            </span>
          </div>
          {publicKey.curve && (
            <div className="info-item">
              <span className="info-label">Curve</span>
              <span className="info-value">{publicKey.curve}</span>
            </div>
          )}
          {publicKey.exponent && (
            <div className="info-item">
              <span className="info-label">Exponent</span>
              <span className="info-value">{publicKey.exponent}</span>
            </div>
          )}
        </div>
        <div style={{ marginTop: 12 }}>
          <span className="info-label">{publicKey.modulus ? 'Modulus' : 'Key'}</span>
          <div className="json-display" style={{ color: 'var(--text-bright)', maxHeight: 160, overflow: 'auto' }}>
            {publicKey.modulus || publicKey.keyHex}
          </div>
        </div>
      </div>
    </div>
  )
}

function ExtensionsCard({
  title,
  extensions,
  emptyText,
}: {
  title: string
  extensions: CertExtension[]
  emptyText: string
}) {
  return (
    <div className="section-card">
      <div className="card-header">
        <h3 style={{ color: 'var(--green)' }}>{title}</h3>
        <span className="badge badge-green">{extensions.length}</span>
      </div>
      <div className="card-body">
        {extensions.length === 0 ? (
          <p style={{ fontSize: 13, color: 'var(--text)' }}>{emptyText}</p>
        ) : (
          <table className="claim-table">
            <thead>
              <tr>
                <th>Extension</th>
                <th>Value</th>
              </tr>
            </thead>
            <tbody>
              {extensions.map((ext, i) => (
                <tr key={`${ext.oid}-${i}`}>
                  <td className="claim-name" style={{ whiteSpace: 'normal' }}>
                    {ext.name}
                    {ext.critical && (
                      <span className="badge badge-red" style={{ marginLeft: 6 }}>
                        CRITICAL
                      </span>
                    )}
                    <div style={{ fontSize: 11, color: 'var(--text)', marginTop: 2 }}>{ext.oid}</div>
                  </td>
                  <td className="claim-value" style={{ whiteSpace: 'pre-wrap' }}>
                    {ext.lines.join('\n')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}

function publicKeySummary(publicKey: PublicKeyInfo): string {
  return publicKey.curve
    ? `${publicKey.algorithm} · ${publicKey.curve}`
    : `${publicKey.algorithm}${publicKey.bits ? ` ${publicKey.bits} bits` : ''}`
}

function useCopy(text: string) {
  const [copied, setCopied] = useState(false)
  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    } catch {
      setCopied(false)
    }
  }
  return { copied, copy }
}

function HostnameResult({ match, hostname, what }: { match: boolean | null; hostname: string; what: string }) {
  if (match === null) return null
  return (
    <p style={{ marginTop: 8, fontSize: 12, color: match ? 'var(--green)' : 'var(--red)' }}>
      {match
        ? `✓ ${hostname.trim()} matches this ${what}`
        : `✗ ${hostname.trim()} does not match any name in this ${what}`}
    </p>
  )
}

function CertificateCards({
  cert,
  index,
  total,
  hostname,
}: {
  cert: CertificateInfo
  index: number
  total: number
  hostname: string
}) {
  const { copied, copy: copyPem } = useCopy(cert.pem)
  const cn = cert.subject.components.find((c) => c.type === 'CN')?.value
  const issuerCn = cert.issuer.components.find((c) => c.type === 'CN')?.value
  const hostMatch = hostname.trim() ? matchesHostname(cert, hostname) : null

  return (
    <>
      {/* Summary */}
      <div className="section-card">
        <div className="card-header">
          <h3 style={{ color: 'var(--accent)' }}>
            {total > 1 ? `Certificate ${index + 1} of ${total}` : 'Certificate'}
          </h3>
          <ValidityBadge cert={cert} />
          {cert.isCa ? (
            <span className="badge badge-cyan">
              CA{cert.pathLength !== null ? ` · PATHLEN ${cert.pathLength}` : ''}
            </span>
          ) : (
            <span className="badge badge-blue">END ENTITY</span>
          )}
          {cert.selfIssued && (
            <span
              className="badge badge-amber"
              title="Issuer and subject names match. Whether it is also self-signed depends on the signature, which is not verified here."
            >
              SELF-ISSUED
            </span>
          )}
          {cert.signatureWeak && <span className="badge badge-red">WEAK SIGNATURE</span>}
        </div>
        <div className="card-body">
          <div className="info-grid">
            <div className="info-item">
              <span className="info-label">Subject (CN)</span>
              <span className="info-value">{cn || cert.subject.text || '—'}</span>
            </div>
            <div className="info-item">
              <span className="info-label">Issuer (CN)</span>
              <span className="info-value">{issuerCn || cert.issuer.text || '—'}</span>
            </div>
            <div className="info-item">
              <span className="info-label">Valid From</span>
              <span className="info-value">{formatDate(cert.notBefore)}</span>
            </div>
            <div className="info-item">
              <span className="info-label">Valid Until</span>
              <span className="info-value">{formatDate(cert.notAfter)}</span>
            </div>
            <div className="info-item">
              <span className="info-label">Public Key</span>
              <span className="info-value">{publicKeySummary(cert.publicKey)}</span>
            </div>
            <div className="info-item">
              <span className="info-label">Signature Algorithm</span>
              <span className="info-value" style={cert.signatureWeak ? { color: 'var(--red)' } : undefined}>
                {cert.signatureAlgorithm}
              </span>
            </div>
            <div className="info-item">
              <span className="info-label">Serial Number</span>
              <span
                className="info-value"
                style={cert.serialNegative ? { color: 'var(--red)' } : undefined}
              >
                {cert.serialNumberHex} ({cert.serialNumberDecimal})
              </span>
            </div>
            <div className="info-item">
              <span className="info-label">Version</span>
              <span className="info-value">v{cert.version}</span>
            </div>
          </div>
          {cert.notBefore && cert.notAfter && (
            <p style={{ marginTop: 12, fontSize: 12, color: 'var(--text)' }}>
              Lifetime: {formatDuration(cert.notBefore, cert.notAfter)} · {cert.derBytes} bytes DER
            </p>
          )}
          {cert.signatureWeak && (
            <p style={{ marginTop: 4, fontSize: 12, color: 'var(--red)' }}>
              This certificate is signed with an algorithm that is no longer considered secure.
            </p>
          )}
          {cert.serialNegative && (
            <p style={{ marginTop: 4, fontSize: 12, color: 'var(--red)' }}>
              The serial number is negative. RFC 5280 requires a positive serial, so this was almost
              certainly issued by a misconfigured CA.
            </p>
          )}
          <HostnameResult match={hostMatch} hostname={hostname} what="certificate" />
        </div>
      </div>

      <SanCard names={cert.subjectAltNames} title="Subject Alternative Names" />

      {/* Subject */}
      <div className="section-card">
        <div className="card-header">
          <h3 style={{ color: 'var(--cyan)' }}>Subject</h3>
          <span className="badge badge-cyan">DN</span>
        </div>
        <div className="card-body">
          <div className="json-display" style={{ marginBottom: 12, color: 'var(--text)' }}>
            {cert.subject.text || '(empty)'}
          </div>
          <NameTable name={cert.subject} />
        </div>
      </div>

      {/* Issuer */}
      <div className="section-card">
        <div className="card-header">
          <h3 style={{ color: 'var(--amber)' }}>Issuer</h3>
          <span className="badge badge-amber">DN</span>
          {cert.selfIssued && (
            <span className="badge badge-amber" title="Identical to the subject name">
              SELF-ISSUED
            </span>
          )}
        </div>
        <div className="card-body">
          <div className="json-display" style={{ marginBottom: 12, color: 'var(--text)' }}>
            {cert.issuer.text || '(empty)'}
          </div>
          <NameTable name={cert.issuer} />
        </div>
      </div>

      <PublicKeyCard publicKey={cert.publicKey} />

      <ExtensionsCard
        title="Extensions"
        extensions={cert.extensions}
        emptyText="No extensions (v1 certificate)"
      />

      {/* Fingerprints */}
      <div className="section-card">
        <div className="card-header">
          <h3 style={{ color: 'var(--cyan)' }}>Fingerprints</h3>
          <span className="badge badge-cyan">DIGESTS</span>
          <button
            className="json-expand-toggle"
            onClick={copyPem}
            title="Copy this certificate as PEM, with the BEGIN/END lines"
          >
            {copied ? 'Copied' : 'Copy PEM'}
          </button>
        </div>
        <div className="card-body">
          <div className="info-item" style={{ marginBottom: 12 }}>
            <span className="info-label">SHA-256</span>
            <span className="info-value">{cert.fingerprintSha256}</span>
          </div>
          <div className="info-item" style={{ marginBottom: 12 }}>
            <span className="info-label">SHA-1</span>
            <span className="info-value">{cert.fingerprintSha1}</span>
          </div>
          <div className="info-item">
            <span className="info-label">Public Key Pin (pin-sha256)</span>
            <span className="info-value">{cert.spkiPinSha256}</span>
          </div>
        </div>
      </div>
    </>
  )
}

function CsrCards({ csr, hostname }: { csr: CsrInfo; hostname: string }) {
  const { copied, copy } = useCopy(csr.pem)
  const cn = csr.subject.components.find((c) => c.type === 'CN')?.value
  const hostMatch = hostname.trim() ? matchesHostname(csr, hostname) : null

  return (
    <>
      <div className="section-card">
        <div className="card-header">
          <h3 style={{ color: 'var(--accent)' }}>Certificate Request</h3>
          <span className="badge badge-blue">CSR · PKCS#10</span>
          {csr.signatureWeak && <span className="badge badge-red">WEAK SIGNATURE</span>}
        </div>
        <div className="card-body">
          <div className="info-grid">
            <div className="info-item">
              <span className="info-label">Subject (CN)</span>
              <span className="info-value">{cn || csr.subject.text || '—'}</span>
            </div>
            <div className="info-item">
              <span className="info-label">Public Key</span>
              <span className="info-value">{publicKeySummary(csr.publicKey)}</span>
            </div>
            <div className="info-item">
              <span className="info-label">Signature Algorithm</span>
              <span className="info-value" style={csr.signatureWeak ? { color: 'var(--red)' } : undefined}>
                {csr.signatureAlgorithm}
              </span>
            </div>
            <div className="info-item">
              <span className="info-label">Version</span>
              <span className="info-value">v{csr.version}</span>
            </div>
          </div>
          <p style={{ marginTop: 12, fontSize: 12, color: 'var(--text)' }}>
            {csr.derBytes} bytes DER · The request&apos;s signature is not verified here.
          </p>
          {csr.signatureWeak && (
            <p style={{ marginTop: 4, fontSize: 12, color: 'var(--red)' }}>
              This request is signed with an algorithm that is no longer considered secure; most CAs
              will reject it.
            </p>
          )}
          <HostnameResult match={hostMatch} hostname={hostname} what="request" />
        </div>
      </div>

      <SanCard names={csr.subjectAltNames} title="Requested Subject Alternative Names" />

      <div className="section-card">
        <div className="card-header">
          <h3 style={{ color: 'var(--cyan)' }}>Subject</h3>
          <span className="badge badge-cyan">DN</span>
        </div>
        <div className="card-body">
          <div className="json-display" style={{ marginBottom: 12, color: 'var(--text)' }}>
            {csr.subject.text || '(empty)'}
          </div>
          <NameTable name={csr.subject} />
        </div>
      </div>

      <PublicKeyCard publicKey={csr.publicKey} />

      <ExtensionsCard
        title="Requested Extensions"
        extensions={csr.extensions}
        emptyText="No extensions requested. The CA decides which extensions the certificate gets."
      />

      {csr.attributes.length > 0 && (
        <div className="section-card">
          <div className="card-header">
            <h3 style={{ color: 'var(--amber)' }}>Attributes</h3>
            <span className="badge badge-amber">{csr.attributes.length}</span>
          </div>
          <div className="card-body">
            <table className="claim-table">
              <thead>
                <tr>
                  <th>Attribute</th>
                  <th>Value</th>
                </tr>
              </thead>
              <tbody>
                {csr.attributes.map((attr, i) => (
                  <tr key={`${attr.oid}-${i}`}>
                    <td className="claim-name" style={{ whiteSpace: 'normal' }}>
                      {attr.name}
                      <div style={{ fontSize: 11, color: 'var(--text)', marginTop: 2 }}>{attr.oid}</div>
                    </td>
                    <td className="claim-value" style={{ whiteSpace: 'pre-wrap' }}>
                      {attr.lines.join('\n')}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className="section-card">
        <div className="card-header">
          <h3 style={{ color: 'var(--cyan)' }}>Public Key Pin</h3>
          <span className="badge badge-cyan">DIGEST</span>
          <button
            className="json-expand-toggle"
            onClick={copy}
            title="Copy this request as PEM, with the BEGIN/END lines"
          >
            {copied ? 'Copied' : 'Copy PEM'}
          </button>
        </div>
        <div className="card-body">
          <div className="info-item">
            <span
              className="info-label"
              title="Usually equals the issued certificate's pin; a CA that re-encodes the key (e.g. a compressed EC point) changes it"
            >
              pin-sha256 of the requested public key
            </span>
            <span className="info-value">{csr.spkiPinSha256}</span>
          </div>
        </div>
      </div>
    </>
  )
}

export function CertificateParser() {
  const [input, setInput] = useState('')
  const [hostname, setHostname] = useState('')
  const [parsed, setParsed] = useState<ParsedCertificateInput | null>(null)
  const [error, setError] = useState<string | null>(null)
  // Parsing is async (fingerprint digests); ignore results from stale keystrokes.
  const requestId = useRef(0)

  const { dragging, dropProps } = useFileDrop(handleChange, setError, readCertificateFile)

  async function handleChange(value: string) {
    setInput(value)
    const id = ++requestId.current
    if (!value.trim()) {
      setParsed(null)
      setError(null)
      return
    }
    try {
      const result = await parseCertificateInput(value)
      if (id !== requestId.current) return
      setParsed(result)
      setError(null)
    } catch (e) {
      if (id !== requestId.current) return
      setParsed(null)
      setError(e instanceof Error ? e.message : 'Unknown error')
    }
  }

  const certs = parsed?.kind === 'certificates' ? parsed.certs : null
  const links = certs ? chainLinks(certs) : []
  const chainOk = links.length > 0 && links.every(Boolean)

  return (
    <>
      <div className="input-section">
        <label htmlFor="cert-input">Paste or drop Certificate or CSR (PEM, DER, base64 DER, or hex)</label>
        <textarea
          id="cert-input"
          value={input}
          onChange={(e) => handleChange(e.target.value)}
          placeholder="-----BEGIN CERTIFICATE-----&#10;MIIDdzCCAl+gAwIBAgIEAgAAuTANBgkqhkiG9w0BAQUFADBaMQswCQYDVQQGEwJJ...&#10;-----END CERTIFICATE-----&#10;&#10;Header/footer optional. Paste a full chain to inspect every certificate, or a certificate request (CSR)."
          spellCheck={false}
          style={{ minHeight: 170 }}
          className={dragging ? 'drag-over' : undefined}
          {...dropProps}
        />
      </div>

      {parsed && (
        <div className="input-section">
          <label htmlFor="cert-hostname">Check Hostname (optional)</label>
          <input
            id="cert-hostname"
            className="text-input"
            value={hostname}
            onChange={(e) => setHostname(e.target.value)}
            placeholder="www.example.com"
            spellCheck={false}
            autoComplete="off"
          />
        </div>
      )}

      {error && (
        <div className="section-card error-card">
          <div className="card-header">
            <h3>Error</h3>
            <span className="badge badge-red">INVALID</span>
          </div>
          <div className="card-body">
            <p className="error-message">{error}</p>
          </div>
        </div>
      )}

      {!parsed && !error && (
        <div className="empty-state">
          <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5">
            <rect x="3" y="4" width="18" height="13" rx="2" />
            <circle cx="12" cy="10" r="2.5" />
            <path d="M9 17.5 8 22l4-2 4 2-1-4.5" />
          </svg>
          <p>Paste a certificate or CSR, or drop a file above, to inspect it</p>
        </div>
      )}

      {parsed?.kind === 'csr' && (
        <div className="output-grid">
          <CsrCards csr={parsed.csr} hostname={hostname} />
        </div>
      )}

      {certs && (
        <div className="output-grid">
          {certs.length > 1 && (
            <div className="section-card">
              <div className="card-header">
                <h3 style={{ color: 'var(--accent)' }}>Chain</h3>
                <span className="badge badge-blue">{certs.length} CERTIFICATES</span>
                {chainOk ? (
                  <span className="badge badge-green">ORDER OK</span>
                ) : (
                  <span className="badge badge-amber">ORDER UNVERIFIED</span>
                )}
              </div>
              <div className="card-body">
                <div className="saml-attributes">
                  {certs.map((c, i) => {
                    const cn = c.subject.components.find((x) => x.type === 'CN')?.value
                    return (
                      <div className="saml-attr-row" key={i}>
                        <span className="saml-attr-name" style={{ minWidth: 40 }}>#{i + 1}</span>
                        <span className="saml-attr-value">
                          {cn || c.subject.text || '(no subject)'}
                          {i < certs.length - 1 && !links[i] && (
                            <span style={{ color: 'var(--amber)' }}>
                              {' '}
                              — issuer does not match the next certificate&apos;s subject
                            </span>
                          )}
                        </span>
                      </div>
                    )
                  })}
                </div>
                <p style={{ marginTop: 10, fontSize: 12, color: 'var(--text)' }}>
                  Chain order is checked by name only. Signatures are not verified — that requires the
                  issuer&apos;s key and a trust store.
                </p>
              </div>
            </div>
          )}

          {certs.map((cert, i) => (
            <CertificateCards
              key={`${cert.fingerprintSha256}-${i}`}
              cert={cert}
              index={i}
              total={certs.length}
              hostname={hostname}
            />
          ))}
        </div>
      )}
    </>
  )
}
