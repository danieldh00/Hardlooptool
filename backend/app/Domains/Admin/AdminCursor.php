<?php

namespace App\Domains\Admin;

/**
 * Pagination cursor: base64url of {"c": changedAt, "i": id}, the same as the previous API.
 */
final class AdminCursor
{
    public static function encode(int $changedAt, string $id): string
    {
        return rtrim(strtr(base64_encode(json_encode(['c' => $changedAt, 'i' => $id], JSON_THROW_ON_ERROR)), '+/', '-_'), '=');
    }

    /**
     * @return array{changedAt: int, id: string}|null
     */
    public static function decode(string $raw): ?array
    {
        $json = base64_decode(strtr($raw, '-_', '+/'), true);
        $data = $json === false ? null : json_decode($json, true);
        if (! is_array($data) || ! is_int($data['c'] ?? null) || ! is_string($data['i'] ?? null) || preg_match('/^[A-Za-z0-9_-]{1,64}$/', $data['i']) !== 1) {
            return null;
        }

        return ['changedAt' => $data['c'], 'id' => $data['i']];
    }
}
