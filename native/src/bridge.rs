use anyhow::{Context as _, Result, anyhow};
use rquickjs::{CatchResultExt, Context, Function, Runtime};
use serde_json::Value;

pub struct Bridge {
    context: Context,
}

impl Bridge {
    pub fn new() -> Result<Self> {
        let runtime = Runtime::new()?;
        let context = Context::full(&runtime)?;
        context.with(|ctx| {
            ctx.eval::<(), _>(include_str!(concat!(env!("OUT_DIR"), "/bridge.js")))
                .catch(&ctx)
                .map_err(|error| anyhow!("Loading TypeScript bridge: {error}"))
        })?;
        Ok(Self { context })
    }

    pub fn call(&mut self, request: Value) -> Result<Value> {
        let request = serde_json::to_string(&request)?;
        let response: String = self.context.with(|ctx| {
            let call = || -> rquickjs::Result<String> {
                let dispatch: Function = ctx.globals().get("nativeDispatch")?;
                dispatch.call((request,))
            };
            call()
                .catch(&ctx)
                .map_err(|error| anyhow!("Running TypeScript bridge: {error}"))
        })?;
        serde_json::from_str(&response).context("Reading TypeScript bridge response")
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn pokemon_menu_attaches_energy_through_a_pick() -> Result<()> {
        let mut bridge = Bridge::new()?;
        let plugin: Value =
            serde_json::from_str(include_str!("../../plugins/pokemon/plugin.json"))?;
        bridge.call(json!({"op":"receive","message":{
            "t":"welcome","you":0,"room":{
                "ours":plugin,"zones":[{"key":"hand","label":"Hand","shared":false}],
                "deck":"deck","cardActions":[],"stats":[],"globals":[],"actions":[]
            }
        }}))?;
        bridge.call(json!({"op":"receive","message":{
            "t":"state","full":true,"zones":{"0/hand":[{"id":"energy","front":{"name":"Energy","kind":"energy"}}]},
            "table":{"set":[{"id":"host","holder":0,"owner":0,"up":true,"front":{"name":"Pikachu","kind":"pokemon"},"x":0,"z":1.88,"turn":0}],"order":["host"]}
        }}))?;
        let menu = bridge.call(json!({"op":"menu","id":"energy"}))?;
        assert_eq!(menu["menu"]["movement"][1]["id"], "attach:pick");
        assert_eq!(menu["menu"]["movement"][1]["label"], "Attach to…");
        assert_eq!(menu["menu"]["movement"][1]["run"], true);
        let pick = bridge.call(json!({"op":"press","id":"energy","action":"attach:pick"}))?;
        assert!(pick["pick"]["hint"].is_string());
        assert_eq!(pick["steps"], json!([]));
        let attach = bridge.call(json!({"op":"pick","id":"host"}))?;
        assert_eq!(
            attach["steps"],
            json!([{"do":"attach","ids":["energy"],"to":"host"}])
        );

        bridge.call(json!({"op":"receive","message":{
            "t":"playable","cards":{"host":"pokemon"},"options":{"host":{
                "play":[],"activate":[],"attack":[{"label":"Quick Attack","command":{"do":"attack","id":"host","key":"Quick Attack"}}]
            }}
        }}))?;
        let attack_menu = bridge.call(json!({"op":"menu","id":"host"}))?;
        let attack_id = attack_menu["menu"]["primary"]["options"][0]["id"]
            .as_str()
            .expect("attack menu ID");
        assert!(!attack_id.contains(char::is_whitespace));
        assert!(!attack_id.contains('"'));
        let attack = bridge.call(json!({"op":"press","id":"host","action":attack_id}))?;
        assert_eq!(attack["steps"][0]["key"], "Quick Attack");

        let draw = bridge.call(json!({"op":"action","id":"plugin:0"}))?;
        assert_eq!(draw["steps"], json!([{"do":"draw","n":1}]));
        let slash = bridge.call(json!({"op":"slash","line":"/draw 3"}))?;
        assert_eq!(slash["steps"], json!([{"do":"draw","n":3}]));
        Ok(())
    }
}
