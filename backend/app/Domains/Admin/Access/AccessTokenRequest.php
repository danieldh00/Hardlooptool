<?php

namespace App\Domains\Admin\Access;

use Illuminate\Foundation\Http\FormRequest;

/**
 * POST /api/access/tokens: name and scope of a new token, confirmed with the admin password.
 */
final class AccessTokenRequest extends FormRequest
{
    /**
     * @return array<string, list<string>>
     */
    public function rules(): array
    {
        return [
            'name' => ['required', 'string', 'max:200'],
            'scope' => ['required', 'string', 'in:read,write'],
            'password' => ['required', 'string', 'max:1000'],
        ];
    }
}
