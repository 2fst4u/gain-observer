// Connects momwire's BLAS/LAPACK calls to OpenBLAS.
//
// momwire's blas.h and route files declare every routine under a build-chosen
// prefix (`go_` here), with LAPACK routines returning void. Some of OpenBLAS's
// return int. Native ABIs ignore the difference; WebAssembly checks a
// function's type on every call, so each routine gets a typed adapter.
//
// Only what the linked route references is listed: an unlisted routine is a
// link error, not a run-time trap.
#include <complex>
#include <cstddef>

using Complex = std::complex<double>;

extern "C" {
// OpenBLAS's own LAPACK kernels return int.
int zgetrf_(int *, int *, Complex *, int *, int *, int *);
int zgetrs_(char *, int *, int *, Complex *, int *, int *, Complex *, int *, int *);
int zgesv_(const int *, const int *, void *, const int *, int *, void *, const int *, int *);
// The reference LAPACK routines bundled with it return void.
void zsytrf_(char *, int *, Complex *, int *, int *, Complex *, int *, int *);
void zsytrs_(char *, int *, int *, Complex *, int *, int *, Complex *, int *, int *);
void zgesvx_(const char *, const char *, const int *, const int *, void *, const int *, void *,
             const int *, int *, char *, double *, double *, void *, const int *, void *,
             const int *, double *, double *, double *, void *, double *, int *);

void cblas_dsyrk(int, int, int, int, int, double, const double *, int, double, double *, int);
void cblas_dgemm(int, int, int, int, int, int, double, const double *, int, const double *, int,
                 double, double *, int);
void cblas_dgemv(int, int, int, int, double, const double *, int, const double *, int, double,
                 double *, int);
double cblas_ddot(int, const double *, int, const double *, int);
void cblas_zgemm(int, int, int, int, int, int, const void *, const void *, int, const void *, int,
                 const void *, void *, int);
void cblas_zgemv(int, int, int, int, const void *, const void *, int, const void *, int,
                 const void *, void *, int);
void cblas_zdotu_sub(int, const void *, int, const void *, int, void *);
void cblas_zdotc_sub(int, const void *, int, const void *, int, void *);

void go_zgetrf_(int *m, int *n, Complex *a, int *lda, int *ipiv, int *info) {
    zgetrf_(m, n, a, lda, ipiv, info);
}
void go_zgetrs_(char *trans, int *n, int *nrhs, Complex *a, int *lda, int *ipiv, Complex *b,
                int *ldb, int *info) {
    zgetrs_(trans, n, nrhs, a, lda, ipiv, b, ldb, info);
}
void go_zgesv_(const int *n, const int *nrhs, void *a, const int *lda, int *ipiv, void *b,
               const int *ldb, int *info) {
    zgesv_(n, nrhs, a, lda, ipiv, b, ldb, info);
}
void go_zsytrf_(char *uplo, int *n, Complex *a, int *lda, int *ipiv, Complex *work, int *lwork,
                int *info) {
    zsytrf_(uplo, n, a, lda, ipiv, work, lwork, info);
}
void go_zsytrs_(char *uplo, int *n, int *nrhs, Complex *a, int *lda, int *ipiv, Complex *b,
                int *ldb, int *info) {
    zsytrs_(uplo, n, nrhs, a, lda, ipiv, b, ldb, info);
}
// The trailing sizes are Fortran's hidden string lengths, which C LAPACK lacks.
void go_zgesvx_(const char *fact, const char *trans, const int *n, const int *nrhs, void *a,
                const int *lda, void *af, const int *ldaf, int *ipiv, char *equed, double *r,
                double *c, void *b, const int *ldb, void *x, const int *ldx, double *rcond,
                double *ferr, double *berr, void *work, double *rwork, int *info, std::size_t,
                std::size_t, std::size_t) {
    zgesvx_(fact, trans, n, nrhs, a, lda, af, ldaf, ipiv, equed, r, c, b, ldb, x, ldx, rcond, ferr,
            berr, work, rwork, info);
}

void go_cblas_dsyrk(int order, int uplo, int trans, int n, int k, double alpha, const double *a,
                    int lda, double beta, double *c, int ldc) {
    cblas_dsyrk(order, uplo, trans, n, k, alpha, a, lda, beta, c, ldc);
}
void go_cblas_dgemm(int order, int ta, int tb, int m, int n, int k, double alpha, const double *a,
                    int lda, const double *b, int ldb, double beta, double *c, int ldc) {
    cblas_dgemm(order, ta, tb, m, n, k, alpha, a, lda, b, ldb, beta, c, ldc);
}
void go_cblas_dgemv(int order, int trans, int m, int n, double alpha, const double *a, int lda,
                    const double *x, int incx, double beta, double *y, int incy) {
    cblas_dgemv(order, trans, m, n, alpha, a, lda, x, incx, beta, y, incy);
}
double go_cblas_ddot(int n, const double *x, int incx, const double *y, int incy) {
    return cblas_ddot(n, x, incx, y, incy);
}
void go_cblas_zgemm(int order, int ta, int tb, int m, int n, int k, const void *alpha,
                    const void *a, int lda, const void *b, int ldb, const void *beta, void *c,
                    int ldc) {
    cblas_zgemm(order, ta, tb, m, n, k, alpha, a, lda, b, ldb, beta, c, ldc);
}
void go_cblas_zgemv(int order, int trans, int m, int n, const void *alpha, const void *a, int lda,
                    const void *x, int incx, const void *beta, void *y, int incy) {
    cblas_zgemv(order, trans, m, n, alpha, a, lda, x, incx, beta, y, incy);
}
void go_cblas_zdotu_sub(int n, const void *x, int incx, const void *y, int incy, void *out) {
    cblas_zdotu_sub(n, x, incx, y, incy, out);
}
void go_cblas_zdotc_sub(int n, const void *x, int incx, const void *y, int incy, void *out) {
    cblas_zdotc_sub(n, x, incx, y, incy, out);
}
}
