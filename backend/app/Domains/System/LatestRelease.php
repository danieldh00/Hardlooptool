<?php

namespace App\Domains\System;

use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;

/**
 * The newest published release (GitHub Releases). Fetched by a queue job (the only place with internet access) and
 * kept in the cache, so the settings screen never waits on GitHub.
 */
final class LatestRelease
{
    private const KEY = 'system.latest_release';

    /**
     * @return array{version: string, url: string, publishedAt: string|null, checkedAt: int}|null
     */
    public function cached(): ?array
    {
        $value = Cache::get(self::KEY);
        if (! is_array($value) || ! is_string($value['version'] ?? null) || ! is_string($value['url'] ?? null) || ! is_int($value['checkedAt'] ?? null)) {
            return null;
        }
        $published = $value['publishedAt'] ?? null;

        return ['version' => $value['version'], 'url' => $value['url'], 'publishedAt' => is_string($published) ? $published : null, 'checkedAt' => $value['checkedAt']];
    }

    /**
     * Asks GitHub for the latest release and caches it. A failure keeps the previous value.
     */
    public function refresh(): bool
    {
        $repository = config('services.github.repository');
        if (! is_string($repository) || preg_match('#^[\w.-]+/[\w.-]+$#', $repository) !== 1) {
            return false;
        }
        try {
            $response = Http::acceptJson()->withHeaders(['User-Agent' => 'hardlopen-app'])->timeout(10)
                ->get('https://api.github.com/repos/'.$repository.'/releases/latest');
        } catch (\Throwable) {
            return false;
        }
        $tag = $response->json('tag_name');
        $url = $response->json('html_url');
        if (! $response->ok() || ! is_string($tag) || preg_match('/^v(\d+\.\d+\.\d+)$/', $tag, $m) !== 1 || ! is_string($url)) {
            return false;
        }
        $published = $response->json('published_at');
        Cache::forever(self::KEY, ['version' => $m[1], 'url' => $url, 'publishedAt' => is_string($published) ? $published : null, 'checkedAt' => time()]);

        return true;
    }
}
