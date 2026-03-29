use anyhow::Result;

#[tokio::main]
async fn main() -> Result<()> {
    println!("===================================");
    println!(" POKEMON DICTIONARY BATCH PIPELINE");
    println!("===================================");

    env_logger::init();
    log::info!("Batch pipeline started");

    // TODO: Phase 1 구현 시작
    Ok(())
}
