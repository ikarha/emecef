import {AxiosResponse} from 'axios';
import {EmecfApiError, getErrorMessage} from './api-error';

const response = (status: number, data: unknown): AxiosResponse => ({
    status,
    statusText: '',
    headers: {},
    data,
    config: {method: 'post', baseURL: 'https://emcf.example/api/invoice', url: '/', headers: {Authorization: 'Bearer secret'}} as never,
});

const axiosError = (status: number, data: unknown) => ({
    message: `Request failed with status code ${status}`,
    config: {method: 'post', baseURL: 'https://emcf.example/api/invoice', url: '/'},
    response: response(status, data),
});

describe('EmecfApiError', () => {
    describe('checkSuccessResponse', () => {
        it('returns data when there is no errorCode', () => {
            expect(EmecfApiError.checkSuccessResponse(response(200, {uid: 'abc'}))).toEqual({uid: 'abc'});
        });

        it('keeps the DGI errorDesc and the raw response', () => {
            const call = () => EmecfApiError.checkSuccessResponse(response(200, {errorCode: '42', errorDesc: 'Motif DGI'}));
            expect(call).toThrow(EmecfApiError);
            try {
                call();
            } catch (e) {
                const {details} = e as EmecfApiError;
                expect(details.code).toBe('42');
                expect(details.description).toBe('Motif DGI');
                expect(details.apiDescription).toBe('Motif DGI');
                expect(details.httpStatus).toBe(200);
                expect(details.endpoint).toBe('POST https://emcf.example/api/invoice/');
                expect(details.responseData).toEqual({errorCode: '42', errorDesc: 'Motif DGI'});
            }
        });

        it('falls back to the dictionary when errorDesc is missing', () => {
            try {
                EmecfApiError.checkSuccessResponse(response(200, {errorCode: '3'}));
            } catch (e) {
                expect((e as EmecfApiError).details.description).toBe(getErrorMessage('3'));
                expect((e as EmecfApiError).details.apiDescription).toBeUndefined();
            }
        });
    });

    describe('fromResponse', () => {
        it('keeps the DGI errorDesc on HTTP 400', () => {
            const {details} = EmecfApiError.fromResponse(axiosError(400, {errorCode: '18', errorDesc: 'Motif DGI'}));
            expect(details.code).toBe('18');
            expect(details.description).toBe('Motif DGI');
            expect(details.httpStatus).toBe(400);
        });

        it('includes the code in the message of an undocumented code', () => {
            const {details} = EmecfApiError.fromResponse(axiosError(400, {errorCode: '77'}));
            expect(details.description).toContain('77');
        });

        it('exposes the response body of an HTTP 500 without errorCode', () => {
            const {details} = EmecfApiError.fromResponse(axiosError(500, {message: 'boom'}));
            expect(details.code).toBe('INTERNAL_SERVER_ERROR');
            expect(details.responseData).toEqual({message: 'boom'});
        });

        it('returns BAD_REQUEST for an HTTP 400 without errorCode', () => {
            const {details} = EmecfApiError.fromResponse(axiosError(400, {}));
            expect(details.code).toBe('BAD_REQUEST');
            expect(details.httpStatus).toBe(400);
        });

        it('returns NETWORK_ERROR with the endpoint when there is no response', () => {
            const {details} = EmecfApiError.fromResponse({message: 'timeout', config: {method: 'post', url: '/'}});
            expect(details.code).toBe('NETWORK_ERROR');
            expect(details.endpoint).toBe('POST /');
        });

        it('never exposes the Authorization header outside stack', () => {
            const {details} = EmecfApiError.fromResponse(axiosError(400, {errorCode: '18'}));
            const {stack, ...exposed} = details;
            expect(JSON.stringify(exposed)).not.toContain('secret');
        });
    });
});
