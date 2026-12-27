# 途播频道表

途播里填：`https://raw.githubusercontent.com/Guairokr/tubo/main/tubo.m3u`

- GitHub 每 6 小时自动重新生成一次（Actions → 生成途播频道表；也可以点 Run workflow 立即生成）。
- 改动画片单：编辑 `config.json` 里的 `kids`，保存后会自动重新生成。
- 漏网的片名加进 `blockTitles`；被误挡的完整片名加进 `allowTitles`。
