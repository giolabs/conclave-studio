//! Browser sign-in for Studio identity. The OAuth access token is only used for UserInfo.
use crate::runner;
use anyhow::{Context, Result, bail, ensure};
use serde::{Deserialize, Serialize, de::DeserializeOwned};
use std::fs;
use std::io::Write;
use std::path::Path;
use std::process::Stdio;
use std::time::{Duration, Instant};
use url::{Url, form_urlencoded};

#[derive(Clone, Copy, Debug, Eq, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Provider {
    Github,
    Google,
}

const PROVIDERS: [Provider; 2] = [Provider::Github, Provider::Google];

struct Client {
    issuer: Url,
    id: String,
}

impl Provider {
    fn client(self) -> Option<Client> {
        let (issuer, id) = match self {
            Self::Github => (
                setting(
                    "CONCLAVE_GITHUB_ISSUER",
                    option_env!("CONCLAVE_GITHUB_ISSUER"),
                ),
                setting(
                    "CONCLAVE_GITHUB_CLIENT_ID",
                    option_env!("CONCLAVE_GITHUB_CLIENT_ID"),
                ),
            ),
            Self::Google => (
                setting(
                    "CONCLAVE_GOOGLE_ISSUER",
                    option_env!("CONCLAVE_GOOGLE_ISSUER"),
                ),
                setting(
                    "CONCLAVE_GOOGLE_CLIENT_ID",
                    option_env!("CONCLAVE_GOOGLE_CLIENT_ID"),
                ),
            ),
        };
        let issuer = https(&issuer?).ok()?;
        if issuer.query().is_some() || issuer.fragment().is_some() {
            return None;
        }
        Some(Client { issuer, id: id? })
    }
}

fn setting(key: &str, compiled: Option<&str>) -> Option<String> {
    std::env::var(key)
        .ok()
        .or_else(|| compiled.map(str::to_owned))
        .map(|value| value.trim().to_owned())
        .filter(|value| !value.is_empty())
}

#[derive(Serialize)]
pub struct Status {
    providers: Vec<Provider>,
    identity: Option<Identity>,
}

#[derive(Clone, Serialize, Deserialize)]
pub struct Identity {
    provider: Provider,
    issuer: String,
    subject: String,
    name: String,
}

#[derive(Deserialize)]
struct Profile {
    sub: String,
    name: Option<String>,
    preferred_username: Option<String>,
}

#[derive(Deserialize)]
struct Metadata {
    issuer: String,
    device_authorization_endpoint: String,
    token_endpoint: String,
    userinfo_endpoint: String,
}

#[derive(Deserialize)]
struct DeviceResponse {
    device_code: String,
    user_code: String,
    verification_uri: String,
    verification_uri_complete: Option<String>,
    expires_in: u64,
    #[serde(default = "default_interval")]
    interval: u64,
}

fn default_interval() -> u64 {
    5
}

#[derive(Serialize)]
pub struct Device {
    user_code: String,
    verification_uri: String,
    poll_ms: u64,
}

#[derive(Deserialize)]
#[serde(untagged)]
enum TokenResponse {
    Error {
        error: String,
    },
    Granted {
        access_token: String,
        token_type: String,
    },
}

#[derive(Serialize)]
#[serde(tag = "status", rename_all = "snake_case")]
pub enum Poll {
    Waiting { poll_ms: u64 },
    SignedIn { identity: Identity },
    Denied,
    Expired,
}

struct Pending {
    client: Client,
    provider: Provider,
    token_endpoint: Url,
    userinfo_endpoint: Url,
    verify: Url,
    device_code: String,
    expires: Instant,
    next: Instant,
    interval: Duration,
}

#[derive(Default)]
pub struct SignIn {
    pending: Option<Pending>,
}

impl SignIn {
    pub fn status(data: &Path) -> Result<Status> {
        let identity = match fs::read(data.join("studio-identity.json")) {
            Ok(raw) => Some(serde_json::from_slice::<Identity>(&raw)?),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => None,
            Err(error) => return Err(error.into()),
        };
        Ok(Status {
            providers: PROVIDERS
                .into_iter()
                .filter(|provider| provider.client().is_some())
                .collect(),
            identity: identity.filter(|profile| {
                profile
                    .provider
                    .client()
                    .is_some_and(|client| client.issuer.as_str() == profile.issuer)
            }),
        })
    }

    pub fn start(&mut self, provider: Provider, directory: &Path) -> Result<Device> {
        self.cancel();
        fs::create_dir_all(directory)?;
        let client = provider
            .client()
            .context("This Studio identity provider is not configured")?;
        let discovery = https(&format!(
            "{}/.well-known/openid-configuration",
            client.issuer.as_str().trim_end_matches('/')
        ))?;
        let metadata: Metadata = request(directory, &discovery, None, None)?;
        ensure!(
            https(&metadata.issuer)? == client.issuer,
            "Identity issuer does not match"
        );
        let device_endpoint = same_origin(&client.issuer, &metadata.device_authorization_endpoint)?;
        let token_endpoint = same_origin(&client.issuer, &metadata.token_endpoint)?;
        let userinfo_endpoint = same_origin(&client.issuer, &metadata.userinfo_endpoint)?;
        let body = form(&[("client_id", &client.id), ("scope", "openid profile")]);
        let response: DeviceResponse = request(directory, &device_endpoint, Some(&body), None)?;
        ensure!(
            !response.device_code.trim().is_empty()
                && !response.user_code.trim().is_empty()
                && response.expires_in > 0,
            "Identity provider returned an incomplete verification challenge"
        );
        let verification = same_origin(&client.issuer, &response.verification_uri)?;
        let verify = match response.verification_uri_complete {
            Some(uri) => same_origin(&client.issuer, &uri)?,
            None => verification.clone(),
        };
        let now = Instant::now();
        let lifetime = response.expires_in.min(1800);
        let interval = Duration::from_secs(response.interval.max(1).min(lifetime));
        self.pending = Some(Pending {
            client,
            provider,
            token_endpoint,
            userinfo_endpoint,
            verify,
            device_code: response.device_code,
            expires: now + Duration::from_secs(lifetime),
            next: now + interval,
            interval,
        });
        Ok(Device {
            user_code: response.user_code,
            verification_uri: verification.to_string(),
            poll_ms: millis(interval),
        })
    }

    pub fn open(&self, directory: &Path) -> Result<()> {
        let pending = self.pending.as_ref().context("Start sign-in first")?;
        ensure!(
            Instant::now() < pending.expires,
            "The verification code expired"
        );
        let status = runner::command(Path::new("open"))
            .arg(pending.verify.as_str())
            .current_dir(directory)
            .status()?;
        ensure!(status.success(), "The system browser could not be opened");
        Ok(())
    }

    pub fn poll(&mut self, data: &Path) -> Result<Poll> {
        let Some(pending) = &mut self.pending else {
            return Ok(Poll::Expired);
        };
        let now = Instant::now();
        if now >= pending.expires {
            self.cancel();
            return Ok(Poll::Expired);
        }
        if pending.next > now {
            return Ok(Poll::Waiting {
                poll_ms: millis(pending.next - now),
            });
        }
        let result = pending.poll(data);
        if !matches!(result, Ok(Poll::Waiting { .. })) {
            self.cancel();
        }
        result
    }

    pub fn cancel(&mut self) {
        self.pending = None;
    }
}

impl Pending {
    fn poll(&mut self, directory: &Path) -> Result<Poll> {
        let body = form(&[
            ("client_id", &self.client.id),
            ("grant_type", "urn:ietf:params:oauth:grant-type:device_code"),
            ("device_code", &self.device_code),
        ]);
        match request(directory, &self.token_endpoint, Some(&body), None)? {
            TokenResponse::Error { error } => match error.as_str() {
                "authorization_pending" => Ok(self.wait(false)),
                "slow_down" => Ok(self.wait(true)),
                "access_denied" => Ok(Poll::Denied),
                "expired_token" => Ok(Poll::Expired),
                _ => bail!("The identity provider rejected the verification request"),
            },
            TokenResponse::Granted {
                access_token,
                token_type,
            } => {
                ensure!(
                    !access_token.is_empty() && token_type.eq_ignore_ascii_case("bearer"),
                    "Invalid identity access token"
                );
                let profile: Profile = request(
                    directory,
                    &self.userinfo_endpoint,
                    None,
                    Some(&access_token),
                )?;
                ensure!(
                    !profile.sub.trim().is_empty(),
                    "Identity provider returned no subject"
                );
                let identity = Identity {
                    provider: self.provider,
                    issuer: self.client.issuer.to_string(),
                    subject: profile.sub,
                    name: profile
                        .name
                        .filter(|name| !name.trim().is_empty())
                        .or(profile.preferred_username)
                        .unwrap_or_else(|| match self.provider {
                            Provider::Github => "GitHub".to_owned(),
                            Provider::Google => "Google".to_owned(),
                        }),
                };
                let mut file = tempfile::NamedTempFile::new_in(directory)?;
                serde_json::to_writer(&mut file, &identity)?;
                file.persist(directory.join("studio-identity.json"))?;
                Ok(Poll::SignedIn { identity })
            }
        }
    }

    fn wait(&mut self, slower: bool) -> Poll {
        if slower {
            self.interval += Duration::from_secs(5);
        }
        self.next = Instant::now() + self.interval;
        Poll::Waiting {
            poll_ms: millis(self.interval),
        }
    }
}

fn millis(duration: Duration) -> u64 {
    (duration.as_millis() as u64).max(100)
}

fn https(value: &str) -> Result<Url> {
    let url = Url::parse(value).context("Invalid identity URL")?;
    ensure!(
        url.scheme() == "https"
            && url.host().is_some()
            && url.username().is_empty()
            && url.password().is_none(),
        "Identity URLs must use HTTPS without embedded credentials"
    );
    Ok(url)
}

fn same_origin(issuer: &Url, value: &str) -> Result<Url> {
    let url = https(value)?;
    ensure!(
        url.origin() == issuer.origin(),
        "An identity URL does not belong to the configured issuer"
    );
    Ok(url)
}

fn form(values: &[(&str, &str)]) -> String {
    form_urlencoded::Serializer::new(String::new())
        .extend_pairs(values.iter().copied())
        .finish()
}

fn request<T: DeserializeOwned>(
    directory: &Path,
    url: &Url,
    body: Option<&str>,
    bearer: Option<&str>,
) -> Result<T> {
    let mut config = String::new();
    if let Some(body) = body {
        config.push_str(&format!(
            "header = \"Content-Type: application/x-www-form-urlencoded\"\ndata = {}\n",
            serde_json::to_string(body)?
        ));
    }
    if let Some(token) = bearer {
        ensure!(
            token
                .bytes()
                .all(|byte| byte.is_ascii_alphanumeric() || b"-._~+/=".contains(&byte)),
            "Invalid identity access token"
        );
        config.push_str(&format!("header = \"Authorization: Bearer {token}\"\n"));
    }
    // curl receives the device code and bearer token on stdin, outside the process arguments.
    let mut child = runner::command(Path::new("curl"))
        .args([
            "-q",
            "--silent",
            "--show-error",
            "--proto",
            "=https",
            "--max-time",
            "12",
            "--max-filesize",
            "1048576",
            "--header",
            "Accept: application/json",
            "--config",
            "-",
            "--write-out",
            "\n%{http_code}",
            "--",
            url.as_str(),
        ])
        .current_dir(directory)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .context("Start identity request")?;
    let sent = child
        .stdin
        .take()
        .context("Identity request has no input")?
        .write_all(config.as_bytes());
    let output = child.wait_with_output()?;
    sent?;
    ensure!(
        output.status.success(),
        "The identity provider could not be reached"
    );
    let status_start = output
        .stdout
        .iter()
        .rposition(|byte| *byte == b'\n')
        .context("Missing identity response status")?;
    let body = &output.stdout[..status_start];
    let status = &output.stdout[status_start + 1..];
    // OAuth device polling returns expected errors such as authorization_pending as HTTP 400.
    ensure!(
        status == b"200" || status == b"400" && config.contains("device_code"),
        "The identity provider could not complete the request"
    );
    serde_json::from_slice(body).context("Invalid identity response")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn identity_endpoints_cannot_change_protocol_origin_or_include_credentials() {
        let issuer = https("https://accounts.example/tenant").unwrap();
        assert!(same_origin(&issuer, "https://accounts.example/token").is_ok());
        assert!(same_origin(&issuer, "http://accounts.example/token").is_err());
        assert!(same_origin(&issuer, "https://other.example/token").is_err());
        assert!(same_origin(&issuer, "https://accounts.example:8443/token").is_err());
        assert!(same_origin(&issuer, "https://user@accounts.example/token").is_err());
    }
}
