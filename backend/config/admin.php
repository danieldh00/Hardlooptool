<?php

/*
 * Admin API (/api/admin/v1). Tokens are normally managed in the database (admin_tokens); these two environment
 * values are a fallback of at least 32 characters. Without any valid token the API does not exist (404).
 */
return [
    'token_read' => env('ADMIN_TOKEN_READ', ''),
    'token_write' => env('ADMIN_TOKEN_WRITE', ''),
    'timezone' => env('APP_TIMEZONE', 'Europe/Amsterdam'),
    'limits' => [
        'read' => 120,
        'write' => 30,
        'fail' => 30,
    ],
];
