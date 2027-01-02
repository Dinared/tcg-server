use std::io::{self, IsTerminal, Write};
use std::time::Duration;

use anyhow::{Context, Result, bail, ensure};
use serde_json::{Value, json};
use ureq::Agent;
use ureq::http::Response;
use url::Url;

use tabletop_client::connection::valid_id;
use crate::text;

pub fn confirm_creation(room: &str, plugin: Option<&str>) -> Result<bool> {
    if plugin.is_some() {
        return Ok(true);
    }
    ensure!(
        io::stdin().is_terminal(),
        "Table {room} does not exist. Pass --name and --plugin to create a new table"
    );
    let confirmation = prompt(&format!(
        "Table {room} does not exist. Create a new table? [y/N] "
    ))?;
    Ok(matches!(
        confirmation.to_ascii_lowercase().as_str(),
        "y" | "yes"
    ))
}

pub fn create(base: &Url, plugin: Option<&str>, password: Option<&str>) -> Result<String> {
    ensure!(
        plugin.is_some() || io::stdin().is_terminal(),
        "Pass --plugin GAME when creating a table without a terminal"
    );
    let agent: Agent = Agent::config_builder()
        .http_status_as_error(false)
        .max_redirects(0)
        .timeout_global(Some(Duration::from_secs(10)))
        .build()
        .into();
    let games_url = base.join("/api/games")?;
    let response = agent
        .get(games_url.as_str())
        .call()
        .context("Could not list installed games")?;
    let games = response_json(response, 200, "Could not list installed games")?;
    let games = games
        .as_array()
        .context("The server sent an invalid game list")?;
    let installed = games
        .iter()
        .filter_map(|game| game["id"].as_str())
        .filter(|id| !id.is_empty() && !id.chars().any(char::is_control))
        .collect::<Vec<_>>();
    ensure!(
        !installed.is_empty(),
        "The server has no installed games with cards yet"
    );
    let plugin = match plugin {
        Some(plugin) => {
            if !installed.contains(&plugin) {
                bail!(
                    "That game is not installed. Available games: {}",
                    installed.join(", ")
                );
            }
            plugin
        }
        None => choose_game(&installed)?,
    };

    let create_url = base.join("/api/rooms")?;
    let response = agent
        .post(create_url.as_str())
        .header("Origin", base.origin().ascii_serialization())
        .send_json(json!({"plugin": plugin, "password": password.unwrap_or("")}))
        .context("Could not create a table")?;
    let created = response_json(response, 201, "Could not create a table")?;
    let id = created["id"]
        .as_str()
        .filter(|id| valid_id(id))
        .context("The server returned an invalid table ID")?;
    Ok(id.to_owned())
}

fn response_json(response: Response<ureq::Body>, status: u16, operation: &str) -> Result<Value> {
    let (parts, mut body) = response.into_parts();
    let json = body.with_config().limit(256_000).read_json::<Value>();
    if parts.status != status {
        let error = json.map(|value| text(&value["error"])).unwrap_or_default();
        if !error.is_empty() {
            bail!("{operation} (HTTP {}): {error}", parts.status.as_u16());
        }
        bail!("{operation} (HTTP {})", parts.status.as_u16());
    }
    json.with_context(|| format!("{operation}: invalid JSON response"))
}

fn choose_game<'a>(installed: &[&'a str]) -> Result<&'a str> {
    println!("Installed games");
    for (index, game) in installed.iter().enumerate() {
        println!("  {}. {game}", index + 1);
    }
    loop {
        let choice = prompt("Choose a game number (Enter to cancel): ")?;
        ensure!(!choice.is_empty(), "Table creation cancelled");
        if let Some(game) = choice
            .parse::<usize>()
            .ok()
            .and_then(|index| index.checked_sub(1))
            .and_then(|index| installed.get(index))
        {
            return Ok(game);
        }
        println!("Choose a number from 1 to {}.", installed.len());
    }
}

fn prompt(message: &str) -> Result<String> {
    print!("{message}");
    io::stdout().flush()?;
    let mut response = String::new();
    io::stdin().read_line(&mut response)?;
    Ok(response.trim().to_owned())
}
