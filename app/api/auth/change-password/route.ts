import { NextResponse } from 'next/server'
import { AuthError, createClient } from '@supabase/supabase-js'
import { getAuthenticatedUser } from '@/lib/auth'
import { ValidationError, validateRequired } from '@/lib/validators'

// Supabase refused the new password itself, so its message is safe to show.
const REJECTED_PASSWORD_CODES = ['weak_password', 'same_password', 'validation_failed']

function validatePassword(value: unknown, fieldName: string): string {
    validateRequired(value, fieldName)
    if (typeof value !== 'string') {
        throw new ValidationError(`${fieldName} must be a string`, 400)
    }
    return value
}

/**
 * @swagger
 * /api/auth/change-password:
 *   post:
 *     summary: Change the password of the logged-in user
 *     description: Requires the current password. On success every existing session of the user ends, including the one that made the request, and a new session is returned. The app must store the new tokens in place of the old ones. Accounts created with Google have no current password until one is set through /api/auth/forgot-password.
 *     tags:
 *       - Authentication
 *     security:
 *       - BearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - current_password
 *               - new_password
 *             properties:
 *               current_password:
 *                 type: string
 *                 format: password
 *                 description: User's current password
 *               new_password:
 *                 type: string
 *                 format: password
 *                 description: New password (minimum 6 characters), different from the current one
 *     responses:
 *       200:
 *         description: Password changed
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 message:
 *                   type: string
 *                   example: Password changed successfully.
 *                 session:
 *                   type: object
 *                   description: Replaces the tokens the app currently stores
 *                   properties:
 *                     access_token:
 *                       type: string
 *                     refresh_token:
 *                       type: string
 *                     expires_in:
 *                       type: integer
 *                       example: 3600
 *                     token_type:
 *                       type: string
 *                       example: bearer
 *       400:
 *         description: Bad request - missing field, wrong current password, or new password not accepted
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 error:
 *                   type: string
 *                   example: Current password is incorrect
 *       401:
 *         description: Unauthorized - invalid or missing authentication token
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 error:
 *                   type: string
 *                   example: Unauthorized - Invalid or missing authentication token
 *       429:
 *         description: Too many attempts
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 error:
 *                   type: string
 *                   example: Too many attempts. Please try again later.
 *       500:
 *         description: Server error
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 error:
 *                   type: string
 *                   example: Failed to change password
 */
export async function POST(request: Request) {
    try {
        const { user, error: authError } = await getAuthenticatedUser()
        if (authError) return authError

        const body = await request.json().catch(() => {
            throw new ValidationError('Invalid JSON body', 400)
        })

        const currentPassword = validatePassword(body?.current_password, 'current_password')
        const newPassword = validatePassword(body?.new_password, 'new_password')

        // One client per request: the shared one would mix up users' sessions,
        // and the one in lib/supabase-server writes the session to cookies.
        const supabase = createClient(
            process.env.NEXT_PUBLIC_SUPABASE_URL!,
            process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
            { auth: { persistSession: false, autoRefreshToken: false } }
        )

        const { data, error: signInError } = await supabase.auth.signInWithPassword({
            email: user.email ?? '',
            password: currentPassword,
        })

        if (signInError) {
            // 400, not 401: the app must not mistake this for an expired login.
            if (signInError.code === 'invalid_credentials') {
                throw new ValidationError('Current password is incorrect', 400)
            }
            throw signInError
        }

        // Supabase ends every session except the one created just above.
        const { error: updateError } = await supabase.auth.updateUser({
            password: newPassword,
            current_password: currentPassword,
        })

        if (updateError) {
            const { error: signOutError } = await supabase.auth.signOut({ scope: 'local' })
            if (signOutError) console.error('Change password sign-out error:', signOutError)

            if (REJECTED_PASSWORD_CODES.includes(updateError.code ?? '')) {
                throw new ValidationError(updateError.message, 400)
            }
            throw updateError
        }

        return NextResponse.json({
            message: 'Password changed successfully.',
            session: {
                access_token: data.session.access_token,
                refresh_token: data.session.refresh_token,
                expires_in: data.session.expires_in,
                token_type: data.session.token_type,
            },
        })
    } catch (error) {
        if (error instanceof ValidationError) {
            return NextResponse.json({ error: error.message }, { status: error.statusCode })
        }
        if (error instanceof AuthError && error.status === 429) {
            return NextResponse.json(
                { error: 'Too many attempts. Please try again later.' },
                { status: 429 }
            )
        }
        console.error('Change password error:', error)
        return NextResponse.json({ error: 'Failed to change password' }, { status: 500 })
    }
}
