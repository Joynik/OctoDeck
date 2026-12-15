use serde_json::{Value, json};
use std::process::Command;

fn visible(text: &str) -> Vec<&str> {
    text.split('>')
        .skip(1)
        .filter_map(|chunk| {
            let label = chunk.split('<').next()?;
            let label = label.trim();
            (!label.is_empty()).then_some(label)
        })
        .collect()
}
fn parse(html: &str, path: &str) -> Result<Value, String> {
    let schema = html
        .split("<script type=\"application/ld+json\">")
        .skip(1)
        .filter_map(|s| {
            let (data, _) = s.split_once("</script>")?;
            serde_json::from_str::<Value>(data).ok()
        })
        .find(|v| {
            v["@type"] == "SoftwareApplication"
                && v["url"]
                    .as_str()
                    .is_some_and(|url| url.trim_end_matches('/').ends_with(path))
        })
        .ok_or("offlineFeed")?;
    let (_, summary) = html
        .rsplit_once("<span>Installs</span>")
        .unwrap_or(("", ""));
    let sidebar = summary.split("<footer").next().unwrap_or_default();
    let field = |key: &str| {
        sidebar.split_once(key).and_then(|(_, rest)| {
            let section = rest.split("</div></div>").next()?;
            visible(section).first().copied()
        })
    };
    let weekly = sidebar
        .split_once("aria-label=\"Weekly installs: ")
        .and_then(|(_, s)| s.split_once('"'))
        .map(|(data, _)| {
            data.split(", ")
                .filter_map(|n| n.replace(',', "").parse::<u64>().ok())
                .take(52)
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();
    let prefix = format!("href=\"{path}/security/");
    let audits: Vec<_> = sidebar
        .split(&prefix)
        .skip(1)
        .filter_map(|s| {
            let (id, body) = s.split_once('"')?;
            if !super::part(id) {
                return None;
            }
            let (body, _) = body.split_once("</a>")?;
            let labels = visible(body);
            Some(json!({"name":labels.first()?,"status":labels.get(1)?,"id":id}))
        })
        .take(12)
        .collect();
    Ok(
        json!({"description":schema["description"].as_str(),"installs":schema["interactionStatistic"]["userInteractionCount"].as_u64(),"stars":field("<span>GitHub Stars</span>"),"firstSeen":field("<span>First Seen</span>"),"weekly":weekly,"audits":audits}),
    )
}
fn fetch(id: &str) -> Result<Value, String> {
    super::skill_url(id)?;
    let url = tauri::Url::parse(id).map_err(|_| "skillLink")?;
    let path = url.path().trim_end_matches('/');
    let out = Command::new("/usr/bin/curl")
        .args([
            "-q",
            "-fsS",
            "--max-time",
            "12",
            "--max-filesize",
            "2097152",
            &format!("https://www.skills.sh{path}"),
        ])
        .output()
        .map_err(|e| e.to_string())?;
    if !out.status.success() {
        return Err("offlineFeed".into());
    }
    parse(&String::from_utf8_lossy(&out.stdout), path)
}
#[tauri::command]
pub(crate) async fn skill_info(id: String) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || fetch(&id))
        .await
        .map_err(|e| e.to_string())?
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_public_metadata() {
        let html = r#"<script type="application/ld+json">{"@type":"SoftwareApplication","url":"https://skills.sh/a/b/c","description":"summary"}</script><article>private body</article><span>Installs</span><span>GitHub Stars</span><div>54</div></div><span>First Seen</span><div>Sep 1, 2025</div></div><a href="/a/b/c/security/test"><span>Test</span><span>Warn</span></a>"#;
        let v = parse(html, "/a/b/c").unwrap();
        assert_eq!(v["stars"], "54");
        let malformed = html.replace(r#""summary""#, "{}");
        assert!(parse(&malformed, "/a/b/c").unwrap()["description"].is_null());
        assert_eq!(v["audits"][0]["status"], "Warn");
        assert!(!v.to_string().contains("private body"));
        assert!(parse(html, "/other/repo/c").is_err());
    }
}
