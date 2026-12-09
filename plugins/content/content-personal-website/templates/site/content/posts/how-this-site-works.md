Every page on this site is a static file, built ahead of time and served from the edge of a network. There is no server to patch and no database to back up.

## Writing a post

1. Write a Markdown draft anywhere. Frontmatter is optional.
2. Publish it with one command:

```
site-publish drafts/my-post.md
```

The script strips the frontmatter, picks a slug, writes the body beside the index, adds the entry newest first, checks every post, and rebuilds the feeds and the search index.

## What gets checked

- Every index entry has a title, an excerpt, a date and tags.
- Every entry has its body file, and every body file has an entry.
- Two tags never share one topic page.
- A removed post is really gone.

## Feeds

Subscribe at [/feed.xml](/feed.xml). Each topic has its own feed too.
