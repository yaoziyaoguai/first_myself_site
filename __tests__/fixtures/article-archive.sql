-- 浏览器回归专用的空库。26 篇触发第二页，只有前两篇带同一标签和合集。
INSERT INTO blog_series (title, slug, description, status)
VALUES ('浏览器测试合集', 'browser-series', '归档交互验证', 'published');

INSERT INTO blog (title, slug, excerpt, content_markdown, published_date, status, visibility, series_id, series_order)
SELECT '归档样本 ' || n, 'browser-post-' || n, '摘要 ' || n, '正文 ' || n,
       DATE '2026-01-01' + n, 'published', 'public',
       CASE WHEN n <= 2 THEN s.id END, CASE WHEN n <= 2 THEN n END
FROM generate_series(1, 26) AS n CROSS JOIN blog_series s WHERE s.slug = 'browser-series';

INSERT INTO blog_tags (_order, _parent_id, id, tag)
SELECT 1, id, 'browser-tag-' || id, '交互验证' FROM blog WHERE slug IN ('browser-post-1', 'browser-post-2');
