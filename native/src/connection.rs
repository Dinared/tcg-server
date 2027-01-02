use std::io::ErrorKind;
use std::net::TcpStream;
use std::time::{Duration, Instant};

use anyhow::{Context, Result, bail, ensure};
use serde_json::Value;
use tungstenite::client::IntoClientRequest;
use tungstenite::{Error, Message, WebSocket, stream::MaybeTlsStream};
use url::Url;

pub struct TableAddress {
    pub room: String,
    origin: String,
    socket: Url,
}

pub struct Destination {
    pub base: Url,
    pub room: Option<String>,
}

impl Destination {
    pub fn parse(input: &str) -> Result<Self> {
        let mut base = Url::parse(input).context("Enter a full server or table URL")?;
        ensure!(
            matches!(base.scheme(), "http" | "https"),
            "The URL must start with http:// or https://"
        );
        ensure!(
            base.username().is_empty() && base.password().is_none(),
            "The URL must not contain credentials"
        );
        let room = if base.path() == "/" {
            None
        } else {
            let id = base
                .path()
                .strip_prefix("/t/")
                .context("Use the server URL or a table invite URL ending in /t/TABLE")?
                .trim_end_matches('/');
            ensure!(valid_id(id), "Invalid table ID");
            Some(id.to_owned())
        };
        base.set_path("/");
        base.set_query(None);
        base.set_fragment(None);
        Ok(Self { base, room })
    }
}

pub fn valid_id(id: &str) -> bool {
    !id.is_empty()
        && id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

impl TableAddress {
    pub fn new(base: &Url, room: &str) -> Result<Self> {
        let mut socket = base.clone();
        let scheme = if base.scheme() == "https" {
            "wss"
        } else {
            "ws"
        };
        socket
            .set_scheme(scheme)
            .map_err(|()| anyhow::anyhow!("Invalid WebSocket scheme"))?;
        socket.set_path(&format!("/ws/{room}"));
        Ok(Self {
            room: room.to_owned(),
            origin: base.origin().ascii_serialization(),
            socket,
        })
    }
}

pub enum Event {
    Message(Value),
    Idle,
    Closed(Option<u16>),
}

pub struct Connection(WebSocket<MaybeTlsStream<TcpStream>>);

impl Connection {
    pub fn open(address: &TableAddress) -> Result<Self> {
        let mut request = address.socket.as_str().into_client_request()?;
        request
            .headers_mut()
            .insert("Origin", address.origin.parse()?);
        let (mut socket, _) = tungstenite::connect(request)
            .with_context(|| format!("Could not connect to {}", address.socket))?;
        let tcp = match socket.get_mut() {
            MaybeTlsStream::Plain(tcp) => tcp,
            MaybeTlsStream::Rustls(tls) => &mut tls.sock,
            _ => bail!("Unsupported WebSocket transport"),
        };
        tcp.set_read_timeout(Some(Duration::from_millis(100)))?;
        tcp.set_write_timeout(Some(Duration::from_secs(5)))?;
        Ok(Self(socket))
    }

    pub fn send(&mut self, value: &Value) -> Result<()> {
        self.0
            .send(Message::Text(value.to_string().into()))
            .context("Could not send to the table")
    }

    pub fn read(&mut self) -> Result<Event> {
        match self.0.read() {
            Ok(Message::Text(text)) => Ok(Event::Message(
                serde_json::from_str(text.as_str()).context("Invalid JSON from the table")?,
            )),
            Ok(Message::Close(frame)) => {
                let _ = self.0.flush();
                Ok(Event::Closed(frame.map(|frame| frame.code.into())))
            }
            Ok(Message::Ping(_)) => {
                self.0.flush().context("Could not send pong")?;
                Ok(Event::Idle)
            }
            Ok(_) => Ok(Event::Idle),
            Err(Error::Io(e))
                if matches!(e.kind(), ErrorKind::WouldBlock | ErrorKind::TimedOut) =>
            {
                Ok(Event::Idle)
            }
            Err(Error::ConnectionClosed) => Ok(Event::Closed(None)),
            Err(e) => Err(e).context("Could not read from the table"),
        }
    }

    pub fn close(&mut self) -> Result<()> {
        self.0
            .close(None)
            .context("Could not close the table connection")?;
        let deadline = Instant::now() + Duration::from_secs(1);
        while Instant::now() < deadline {
            if matches!(self.read()?, Event::Closed(_)) {
                break;
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_server_and_invite_urls() {
        let lobby = Destination::parse("http://127.0.0.1:3000/?from=local").unwrap();
        assert_eq!(lobby.base.as_str(), "http://127.0.0.1:3000/");
        assert_eq!(lobby.room, None);

        let invite = Destination::parse("https://table.example/t/sample_123/?sit#top").unwrap();
        assert_eq!(invite.base.as_str(), "https://table.example/");
        let table = TableAddress::new(&invite.base, invite.room.as_deref().unwrap()).unwrap();
        assert_eq!(table.origin, "https://table.example");
        assert_eq!(table.socket.as_str(), "wss://table.example/ws/sample_123");
    }

    #[test]
    fn rejects_invalid_urls() {
        for url in [
            "ftp://table.example/",
            "http://user@table.example/t/game",
            "http://table.example/t/",
            "http://table.example/t/a/b",
        ] {
            assert!(Destination::parse(url).is_err(), "{url}");
        }
    }
}
