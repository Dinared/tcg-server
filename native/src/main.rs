mod bridge;
mod connection;
mod lobby;
#[allow(dead_code)]
mod server_config;
#[allow(dead_code)]
mod sidecar;

use std::env;
use std::fs::File;
use std::io::{self, BufRead, Read, Write};
use std::path::Path;
use std::sync::mpsc;
use std::time::{Duration, Instant};

use anyhow::{Context, Result, bail, ensure};
use bridge::Bridge;
use connection::{Connection, Destination, Event, TableAddress};
use serde_json::{Value, json};

const MAX_SERVER_MESSAGE: usize = 300_000;

const USAGE: &str = "Usage: tabletop-client http(s)://HOST[/t/TABLE] [--name NAME] [--color '#RRGGBB'] [--password PASSWORD] [--plugin GAME]
An invite joins a table anonymously unless you give a player name.
A server URL creates a table and requires --name. Use --plugin to select an installed game without a prompt.";

const COMMANDS: &str = "help                       Show commands
view                       Show visible table state
cards                      List visible cards and IDs
deck PATH                  Load a deck file, replacing your current deck
players                    Show players and spectators
actions                    List table actions and IDs
action ID                  Run a table action
menu CARD                  Show the card menu and its action IDs
press CARD ACTION [CONTROL]  Use a card action (run, plus, or minus)
pick [TARGET]              Choose a card target or cancel
input [TEXT]               Complete or cancel a menu input
select [CARD ...]          Select cards for slash commands
answer CHOICE [CARD ...]   Answer the current question (choice numbers start at 1)
vote yes|no                Answer a table proposal
byhand                     End guided setup or a card question
password PASSWORD          Enter a password when prompted
/COMMAND                   Run a shared slash command
quit                       Disconnect";

struct Options {
    destination: Destination,
    profile: Value,
    password: Option<String>,
    plugin: Option<String>,
}

impl Options {
    fn parse() -> Result<Option<Self>> {
        let mut args = env::args().skip(1);
        let mut invite = None;
        let mut name = None;
        let mut color = None;
        let mut password = None;
        let mut plugin = None;
        while let Some(arg) = args.next() {
            match arg.as_str() {
                "--help" | "-h" => return Ok(None),
                "--name" => name = Some(args.next().context("--name requires a player name")?),
                "--color" => color = Some(args.next().context("--color requires #RRGGBB")?),
                "--password" => {
                    password = Some(args.next().context("--password requires a password")?)
                }
                "--plugin" => plugin = Some(args.next().context("--plugin requires a game ID")?),
                _ if arg.starts_with('-') => bail!("Unknown option {arg}\n{USAGE}"),
                _ if invite.is_some() => bail!("Expected one server or table invite URL\n{USAGE}"),
                _ => invite = Some(arg),
            }
        }
        let destination = Destination::parse(&invite.context(USAGE)?)?;
        ensure!(color.is_none() || name.is_some(), "--color requires --name");
        let color = color.unwrap_or_else(|| "#4875de".into());
        ensure!(
            color.len() == 7
                && color.starts_with('#')
                && color.as_bytes()[1..].iter().all(u8::is_ascii_hexdigit),
            "Use #RRGGBB for --color"
        );
        let profile = if let Some(name) = name {
            ensure!(
                name.chars().any(|c| !c.is_whitespace() && !c.is_control()),
                "Enter a player name"
            );
            json!({"name": name, "color": color})
        } else {
            Value::Null
        };
        Ok(Some(Self {
            destination,
            profile,
            password,
            plugin,
        }))
    }

    fn hello(&self, password: Option<&str>) -> Value {
        json!({"do": "hello", "profile": self.profile, "watch": self.profile.is_null(), "password": password})
    }
}

#[derive(Default)]
struct Session {
    seat: Option<i64>,
    welcomed: bool,
    initialized: bool,
    password_requested: bool,
    players: Value,
    info: Value,
    question: Value,
    selected: Vec<String>,
}

// Text from another player must not send terminal control sequences.
fn text(value: &Value) -> String {
    value
        .as_str()
        .unwrap_or_default()
        .chars()
        .map(|c| if c.is_control() { ' ' } else { c })
        .collect()
}

fn list(value: &Value) -> &[Value] {
    value.as_array().map_or(&[], Vec::as_slice)
}

impl Session {
    fn receive(
        &mut self,
        bridge: &mut Bridge,
        address: &TableAddress,
        message: Value,
    ) -> Result<()> {
        match message["t"].as_str() {
            Some(kind @ ("welcome" | "state" | "players" | "table" | "playable")) => {
                bridge.call(json!({"op": "receive", "message": message}))?;
                match kind {
                    "welcome" => {
                        self.welcomed = true;
                        self.seat = message["you"].as_i64();
                    }
                    "players" => self.players = message,
                    "table" => {
                        self.info = message["info"].clone();
                        if self.welcomed && !self.initialized {
                            self.initialized = true;
                            let room = &address.room;
                            match self.seat {
                                Some(seat) => println!("Joined {room} as seat {seat}"),
                                None => println!("Watching {room}"),
                            }
                            println!("Type help for commands.");
                        }
                    }
                    _ => {}
                }
            }
            Some("password") => {
                self.password_requested = true;
                println!("{} (type password PASSWORD)", text(&message["text"]));
            }
            Some("gone") => bail!("{}", text(&message["text"])),
            Some("notice") => println!("{}", text(&message["text"])),
            Some("log") => {
                for line in list(&message["lines"]) {
                    let name = text(&line["name"]);
                    let message = text(&line["text"]);
                    if name.is_empty() {
                        println!("{message}");
                    } else {
                        println!("{name}: {message}");
                    }
                }
            }
            Some("asked") => {
                self.question = message["asked"]["question"].clone();
                if !self.question.is_null() {
                    println!("Question: {}", self.question);
                }
            }
            Some(
                "vote" | "peek" | "browse" | "shown" | "whisper" | "roll" | "saves" | "tokens",
            ) => {
                println!("{message}");
            }
            _ => {}
        }
        Ok(())
    }

    fn command(
        &mut self,
        bridge: &mut Bridge,
        connection: &mut Connection,
        line: &str,
    ) -> Result<()> {
        let mut words = line.split_whitespace();
        let Some(command) = words.next() else {
            return Ok(());
        };
        let args = words.collect::<Vec<_>>();
        let tail = line[command.len()..].trim_start();
        let result = match (command, args.as_slice()) {
            ("help", []) => {
                println!("{COMMANDS}");
                return Ok(());
            }
            ("view", []) => {
                let mut view = bridge.call(json!({"op": "view"}))?;
                view["info"] = self.info.clone();
                println!("{view}");
                return Ok(());
            }
            ("cards", []) => {
                let cards = bridge.call(json!({"op": "cards"}))?;
                for card in list(&cards) {
                    let name = text(&card["front"]["name"]);
                    println!(
                        "{}  {}/{}  {}",
                        text(&card["id"]),
                        card["holder"],
                        text(&card["zone"]),
                        if !name.is_empty() {
                            &name
                        } else if card["faceUp"] == true {
                            "Face up"
                        } else {
                            "Face down"
                        },
                    );
                }
                return Ok(());
            }
            ("players", []) => {
                println!("{}", self.players);
                return Ok(());
            }
            ("deck", [_, ..]) => {
                ensure!(self.seat.is_some(), "Take a seat to load a deck");
                return connection.send(&read_deck(Path::new(tail))?);
            }
            ("actions", []) => json!({"op": "actions"}),
            ("action", [id]) => json!({"op": "action", "id": id}),
            ("menu", [id]) => json!({"op": "menu", "id": id}),
            ("press", [id, action]) => json!({"op": "press", "id": id, "action": action}),
            ("press", [id, action, control @ ("run" | "plus" | "minus")]) => {
                json!({"op": "press", "id": id, "action": action, "control": control})
            }
            ("pick", []) => json!({"op": "pick"}),
            ("pick", [id]) => json!({"op": "pick", "id": id}),
            ("input", []) => json!({"op": "input"}),
            ("input", _) => json!({"op": "input", "value": tail}),
            ("select", _) => {
                self.selected = args.iter().map(|s| s.to_string()).collect();
                return Ok(());
            }
            ("answer", [choice, ids @ ..]) => {
                return connection.send(&self.answer(choice, ids)?);
            }
            ("vote", [yes @ ("yes" | "no")]) => {
                return connection.send(&json!({"do": "agree", "yes": *yes == "yes"}));
            }
            ("byhand", []) => return connection.send(&json!({"do": "byhand"})),
            (slash, _) if slash.starts_with('/') => {
                json!({"op": "slash", "line": line, "ids": self.selected})
            }
            _ => bail!("Unknown command or arguments. Type help for commands."),
        };
        let result = bridge.call(result)?;
        for key in ["menu", "actions", "pick", "input"] {
            if let Some(value) = result.get(key).filter(|v| !v.is_null()) {
                println!("{key}: {value}");
            }
        }
        for note in list(&result["notes"]) {
            println!("{}", text(note));
        }
        for step in list(&result["steps"]) {
            if step.get("do").is_some() {
                connection.send(step)?;
            } else {
                println!("local: {step}");
            }
        }
        Ok(())
    }

    fn answer(&self, choice: &str, ids: &[&str]) -> Result<Value> {
        ensure!(!self.question.is_null(), "There is no question to answer");
        let index = choice
            .parse::<usize>()?
            .checked_sub(1)
            .context("Choice numbers start at 1")?;
        let choice = list(&self.question["choices"])
            .get(index)
            .context("Unknown choice number")?;
        let mut answer =
            json!({"do": "answer", "step": self.question["step"], "port": choice["port"]});
        if self.question["cards"].is_array() {
            answer["ids"] = json!(ids);
        } else {
            ensure!(ids.is_empty(), "This question has no cards to choose");
            if let Some(value) = choice.get("value") {
                answer["value"] = value.clone();
            }
        }
        Ok(answer)
    }
}

fn read_deck(path: &Path) -> Result<Value> {
    let mut text = String::new();
    File::open(path)
        .with_context(|| format!("Could not open deck {}", path.display()))?
        .take(MAX_SERVER_MESSAGE as u64 + 1)
        .read_to_string(&mut text)
        .context("Could not read the deck as UTF-8")?;
    ensure!(!text.trim().is_empty(), "The deck file is empty");
    ensure!(
        text.len() <= MAX_SERVER_MESSAGE,
        "The deck file is too large"
    );
    let name = path
        .file_stem()
        .and_then(|stem| stem.to_str())
        .unwrap_or("Deck");
    let message = json!({"do": "deck", "name": name, "text": text});
    ensure!(
        message.to_string().len() <= MAX_SERVER_MESSAGE,
        "The deck file is too large"
    );
    Ok(message)
}

fn join(
    options: &Options,
    bridge: &mut Bridge,
    address: &TableAddress,
) -> Result<Option<(Connection, Session)>> {
    let mut connection = Connection::open(address)?;
    connection.send(&options.hello(options.password.as_deref()))?;

    // The table server sends close code 4004 only when the room could not be found.
    let deadline = Instant::now() + Duration::from_secs(15);
    let mut session = Session::default();
    let mut rejection = None;
    while Instant::now() < deadline {
        match connection.read()? {
            Event::Message(message) if message["t"] == "gone" => {
                rejection = Some(text(&message["text"]));
            }
            Event::Message(message) => {
                session.receive(bridge, address, message)?;
                if session.welcomed || session.password_requested {
                    return Ok(Some((connection, session)));
                }
            }
            Event::Closed(Some(4004)) => return Ok(None),
            Event::Closed(_) => bail!(
                "{}",
                rejection
                    .as_deref()
                    .unwrap_or("The server closed the connection before the table was ready")
            ),
            Event::Idle => {}
        }
    }
    bail!("Timed out waiting for the table")
}

fn run(options: Options) -> Result<()> {
    let mut bridge = Bridge::new()?;
    let base = &options.destination.base;
    let plugin = options.plugin.as_deref();
    if let Some(room) = &options.destination.room {
        let address = TableAddress::new(base, room)?;
        if let Some((connection, session)) = join(&options, &mut bridge, &address)? {
            return play(&options, &mut bridge, &address, connection, session);
        }
        ensure!(
            !options.profile.is_null(),
            "Table {room} does not exist. Pass --name to create a new table"
        );
        if !lobby::confirm_creation(room, plugin)? {
            return Ok(());
        }
    }
    ensure!(
        !options.profile.is_null(),
        "Pass --name to create a table and take a seat"
    );
    let room = lobby::create(base, plugin, options.password.as_deref())?;
    println!("Created table: {}", base.join(&format!("/t/{room}"))?);
    let address = TableAddress::new(base, &room)?;
    let (connection, session) = join(&options, &mut bridge, &address)?
        .context("The newly created table could not be found")?;
    play(&options, &mut bridge, &address, connection, session)
}

fn play(
    options: &Options,
    bridge: &mut Bridge,
    address: &TableAddress,
    mut connection: Connection,
    mut session: Session,
) -> Result<()> {
    let (input, commands) = mpsc::sync_channel(32);
    std::thread::spawn(move || {
        for line in io::stdin().lock().lines() {
            if input.send(line).is_err() {
                break;
            }
        }
    });

    let mut pending = None;
    let mut deadline = Instant::now() + Duration::from_secs(15);
    loop {
        if pending.is_none() {
            match commands.try_recv() {
                Ok(line) => pending = Some(line.context("Could not read terminal input")?),
                Err(mpsc::TryRecvError::Disconnected) if session.initialized => {
                    return connection.close();
                }
                Err(mpsc::TryRecvError::Disconnected) if session.password_requested => {
                    bail!("The table requires a password");
                }
                Err(_) => {}
            }
        }
        if let Some(line) = pending.as_deref().map(str::trim) {
            if line == "quit" {
                return connection.close();
            }
            if session.password_requested && !session.welcomed {
                if let Some(password) = line.strip_prefix("password ") {
                    connection.send(&options.hello(Some(password)))?;
                    session.password_requested = false;
                    deadline = Instant::now() + Duration::from_secs(15);
                } else {
                    println!("This table needs a password. Type password PASSWORD.");
                }
                pending = None;
            } else if session.initialized {
                if let Err(error) = session.command(bridge, &mut connection, line) {
                    eprintln!("{error:#}");
                }
                pending = None;
            }
        }

        match connection.read()? {
            Event::Message(message) => session.receive(bridge, address, message)?,
            Event::Idle => {}
            Event::Closed(_) if session.initialized => return Ok(()),
            Event::Closed(_) => {
                bail!("The server closed the connection before the table was ready")
            }
        }
        io::stdout().flush()?;
        ensure!(
            session.initialized || session.password_requested || Instant::now() < deadline,
            "Timed out waiting for the table"
        );
    }
}

fn main() -> Result<()> {
    match Options::parse()? {
        Some(options) => run(options),
        None => {
            println!("{USAGE}");
            Ok(())
        }
    }
}
