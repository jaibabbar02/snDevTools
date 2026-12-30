import crypto from 'crypto';
import http from 'http';
import open from 'open';
import axios from 'axios';

function base64url(buffer) {
  return buffer.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
}

function generatePKCE() {
  const verifier = base64url(crypto.randomBytes(32));
  const challenge = base64url(crypto.createHash('sha256').update(verifier).digest());
  return { verifier, challenge };
}

function generateState() {
  return base64url(crypto.randomBytes(16));
}

export async function oauthLogin(instance, clientId) {
  const redirectUri = 'http://localhost:8765/callback';
  const { verifier, challenge } = generatePKCE();
  const state = generateState();

  const authUrl =
    `${instance}/oauth_auth.do?response_type=code&client_id=${encodeURIComponent(clientId)}` +
    `&redirect_uri=${encodeURIComponent(redirectUri)}&code_challenge=${challenge}` +
    `&code_challenge_method=S256&state=${state}`;

  const code = await new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      if (req.url.startsWith('/callback')) {
        const url = new URL(req.url, redirectUri);
        const authCode = url.searchParams.get('code');
        const returnedState = url.searchParams.get('state');

        if (returnedState !== state) {
          res.end('Invalid state parameter. Login failed.');
          server.close();
          reject(new Error('Invalid state parameter'));
          return;
        }

        res.end('Login successful. You can close this window.');
        server.close();

        if (!authCode) reject(new Error('No code returned'));
        resolve(authCode);
      }
    });

    server.listen(8765, () => open(authUrl));
  });

  const tokenResponse = await axios.post(
    `${instance}/oauth_token.do`,
    new URLSearchParams({
      grant_type: 'authorization_code',
      client_id: clientId,
      code,
      redirect_uri: redirectUri,
      code_verifier: verifier
    }),
    { headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }
  );

  return {
    accessToken: tokenResponse.data.access_token,
    refreshToken: tokenResponse.data.refresh_token,
    expiresAt: Date.now() + tokenResponse.data.expires_in * 1000
  };
}
