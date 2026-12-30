import {AxiosResponse} from 'axios';

export interface EmecfErrorDetails {
    code: string;
    description: string;
    /** Statut HTTP renvoyé par l'API e-MECeF, si disponible. */
    httpStatus?: number;
    /** `errorDesc` brut renvoyé par l'API e-MECeF, non modifié. */
    apiDescription?: string;
    /** Corps brut de la réponse de l'API e-MECeF. */
    responseData?: unknown;
    /** Méthode et URL de l'appel en échec, ex. `POST /invoice/`. */
    endpoint?: string;
    stack?: unknown;
}

type ApiErrorBody = { errorCode?: string | number; errorDesc?: string };

type RequestConfigLike = { method?: string; baseURL?: string; url?: string };

export class EmecfApiError extends Error {
    public readonly details: EmecfErrorDetails;

    constructor(details: EmecfErrorDetails) {
        super(`${details.code} : ${details.description}`);
        this.name = 'E-MECEF-ERROR';
        this.details = details;
    }

    /**
     * Vérifie qu'une réponse HTTP 200 ne contient pas un errorCode applicatif.
     * Lance directement un EmecfApiError si c'est le cas.
     */
    static checkSuccessResponse<T>(response: AxiosResponse<T & ApiErrorBody>): T {
        const data = response?.data;
        if (data?.errorCode) {
            throw EmecfApiError.fromBody(data, {
                httpStatus: response.status,
                endpoint: describeEndpoint(response.config),
            });
        }
        return data;
    }

    /**
     * Construit un EmecfApiError à partir d'une erreur Axios (HTTP 4xx/5xx ou réseau).
     */
    static fromResponse(error: unknown): EmecfApiError {
        const asAxiosError = error as {
            response?: AxiosResponse<ApiErrorBody>;
            config?: RequestConfigLike;
            message?: string;
            code?: string;
        };
        const endpoint = describeEndpoint(asAxiosError?.config);

        // Erreur réseau (pas de réponse du serveur)
        if (!asAxiosError?.response) {
            return new EmecfApiError({
                code: 'NETWORK_ERROR',
                description: getErrorMessage('NETWORK_ERROR'),
                endpoint,
                stack: error,
            });
        }

        const {status, data} = asAxiosError.response;
        const context = {httpStatus: status, endpoint, stack: error};

        // Code applicatif renvoyé par la DGI : sa description prime, quel que soit le statut HTTP.
        if (data?.errorCode) {
            return EmecfApiError.fromBody(data, context);
        }

        if (status === 400) {
            return new EmecfApiError({
                code: 'BAD_REQUEST',
                description: getErrorMessage('BAD_REQUEST'),
                responseData: data,
                ...context,
            });
        }

        if (status === 500) {
            return new EmecfApiError({
                code: 'INTERNAL_SERVER_ERROR',
                description: getErrorMessage('INTERNAL_SERVER_ERROR'),
                responseData: data,
                ...context,
            });
        }

        return new EmecfApiError({
            code: 'UNKNOWN_ERROR',
            description: asAxiosError.message || getErrorMessage('UNKNOWN_ERROR'),
            responseData: data,
            ...context,
        });
    }

    private static fromBody(
        data: ApiErrorBody,
        context: Pick<EmecfErrorDetails, 'httpStatus' | 'endpoint' | 'stack'>,
    ): EmecfApiError {
        const code = String(data.errorCode);
        const apiDescription = data.errorDesc?.trim() || undefined;
        return new EmecfApiError({
            code,
            description: apiDescription || getErrorMessage(code),
            apiDescription,
            responseData: data,
            ...context,
        });
    }
}

function describeEndpoint(config?: RequestConfigLike): string | undefined {
    if (!config?.url && !config?.baseURL) return undefined;
    return `${(config.method || 'get').toUpperCase()} ${config.baseURL ?? ''}${config.url ?? ''}`;
}

export function getErrorMessage(errorCode: string): string {
    return errors[errorCode]
        || `Code e-MECeF ${errorCode} non documenté par la librairie. Contactez le support technique e-mecef pour plus d'assistance.`;
}

export const errors: Record<string, string> = {
    'INTERNAL_SERVER_ERROR': 'Erreur interne du serveur emecef, veuillez réessayer ultérieurement.',
    'VALIDATION_ERROR': 'Données invalides.',
    'BAD_REQUEST': 'Requête invalide, veuillez vérifier les données envoyées.',
    'UNKNOWN_ERROR': 'Une erreur inconnue s\'est produite, veuillez vérifier votre connexion Internet ou si vous avez écrit correctement l\'URL de l\'API.',
    'NETWORK_ERROR': 'Erreur de réseau, veuillez vérifier votre connexion Internet.',

    '1': 'Le nombre maximum de factures en attente est dépassé',
    '3': 'Le type de facture n\'est pas valide',
    '4': 'La référence de la facture originale est manquante',
    '5': 'La référence de la facture originale ne comporte pas 24 caractères',
    '6': 'La valeur de l\'AIB n\'est pas valide',
    '7': 'Le type de paiement n\'est pas valide',
    '8': 'La facture doit contenir des articles',
    '9': 'Le groupe de taxation au niveau des articles n\'est pas valide',
    '10': 'La référence de la facture originale ne peut pas être validée, veuillez réessayer plus tard',
    '11': 'La référence de la facture originale n\'est pas valide (la facture originale est introuvable)',
    '12': 'La référence de la facture originale n\'est pas valide (le montant sur la facture d\'avoir a dépassé le montant de la facture originale)',
    // Libellé déduit d'un cas observé (non documenté par la DGI) : avoir déclaré avec un IFU client
    // différent de celui de la facture originale.
    '18': 'Les informations du client de la facture d\'avoir ne correspondent pas à celles de la facture originale (IFU notamment)',
    '20': 'La facture n\'existe pas ou elle est déjà finalisée / annulée',
    '99': 'Erreur lors du traitement de la demande',
};
