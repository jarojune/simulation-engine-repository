/*
 * The OWA-EPANET side of pipe-network's reference recording (phase 5, step 5; P5-D9, P5-D10).
 * Dev-only: compiled against a pinned OWA-EPANET checkout by tools/references/pipe-network-epanet.ts,
 * never shipped and never run in CI.
 *
 *   pipe-network-epanet <network.inp> <report.rpt> <headError_m> <flowChange_Lps> <trials>
 *
 * Opens the network, solves its hydraulics once (time zero, steady state) and prints JSON on
 * stdout: every node's head and demand, every link's flow, EPANET's convergence statistics, and
 * the shape of its sparse factorisation (the fill-ins its multiple minimum degree order gives).
 *
 * Accuracy. EPANET stops when the sum of flow changes over the sum of flows falls below
 * ACCURACY, which the toolkit will not set below 1e-8. So the two other criteria of EPANET 2.2
 * are set as well: the largest head-loss error of any link (HEADERROR, m) and the largest flow
 * change (FLOWCHANGE, L/s). Newton's method converges quadratically, so with both near rounding
 * the solution printed is EPANET's to rounding, not to its default tolerance.
 *
 * The fill is read from EPANET's internal sparse-matrix structure (`Smatrix`, smatrix.c), which
 * the toolkit does not expose: `Ncoeffs` counts the off-diagonal coefficients after symbolic
 * factorisation, one per link plus one per fill-in, so the fill is Ncoeffs - Nlinks.
 */

#include <stdio.h>
#include <stdlib.h>

#include "epanet2_2.h"
#include "types.h"

static void fail(const char *what, int code)
{
    fprintf(stderr, "pipe-network-epanet: %s failed with EPANET error %d\n", what, code);
    exit(1);
}

#define CHECK(call)                     \
    do                                  \
    {                                   \
        int code_ = (call);             \
        if (code_ > 100) fail(#call, code_); \
        if (code_ > 0) warnings = code_; \
    } while (0)

int main(int argc, char **argv)
{
    EN_Project ph = NULL;
    int warnings = 0;
    int nnodes, nlinks, njuncs = 0, type, i;
    long t;
    double v;
    char id[EN_MAXID + 1];

    if (argc != 6)
    {
        fprintf(stderr, "usage: pipe-network-epanet <in.inp> <out.rpt> <headError> <flowChange> <trials>\n");
        return 2;
    }

    CHECK(EN_createproject(&ph));
    CHECK(EN_open(ph, argv[1], argv[2], ""));
    CHECK(EN_setoption(ph, EN_ACCURACY, 1e-8));
    CHECK(EN_setoption(ph, EN_HEADERROR, atof(argv[3])));
    CHECK(EN_setoption(ph, EN_FLOWCHANGE, atof(argv[4])));
    CHECK(EN_setoption(ph, EN_TRIALS, atof(argv[5])));
    CHECK(EN_getcount(ph, EN_NODECOUNT, &nnodes));
    CHECK(EN_getcount(ph, EN_LINKCOUNT, &nlinks));

    CHECK(EN_openH(ph));
    CHECK(EN_initH(ph, EN_NOSAVE));
    CHECK(EN_runH(ph, &t));

    printf("{\n  \"warning\": %d,\n", warnings);

    EN_getstatistic(ph, EN_ITERATIONS, &v);
    printf("  \"iterations\": %d,\n", (int)v);
    EN_getstatistic(ph, EN_RELATIVEERROR, &v);
    printf("  \"relativeError\": %.17g,\n", v);
    EN_getstatistic(ph, EN_MAXHEADERROR, &v);
    printf("  \"maxHeadError\": %.17g,\n", v);
    EN_getstatistic(ph, EN_MAXFLOWCHANGE, &v);
    printf("  \"maxFlowChange\": %.17g,\n", v);

    printf("  \"nodes\": [\n");
    for (i = 1; i <= nnodes; i++)
    {
        double head, demand;
        CHECK(EN_getnodeid(ph, i, id));
        CHECK(EN_getnodetype(ph, i, &type));
        if (type == EN_JUNCTION) njuncs++;
        CHECK(EN_getnodevalue(ph, i, EN_HEAD, &head));
        CHECK(EN_getnodevalue(ph, i, EN_DEMAND, &demand));
        printf("    { \"id\": \"%s\", \"junction\": %s, \"head\": %.17g, \"demand\": %.17g }%s\n", id,
               type == EN_JUNCTION ? "true" : "false", head, demand, i < nnodes ? "," : "");
    }
    printf("  ],\n  \"links\": [\n");
    for (i = 1; i <= nlinks; i++)
    {
        CHECK(EN_getlinkid(ph, i, id));
        CHECK(EN_getlinkvalue(ph, i, EN_FLOW, &v));
        printf("    { \"id\": \"%s\", \"flow\": %.17g }%s\n", id, v, i < nlinks ? "," : "");
    }

    {
        Smatrix *sm = &ph->hydraul.smatrix;
        printf("  ],\n  \"sparse\": { \"junctions\": %d, \"links\": %d, \"coefficients\": %d, "
               "\"fill\": %d, \"factorEntries\": %d }\n}\n",
               njuncs, nlinks, sm->Ncoeffs, sm->Ncoeffs - nlinks, sm->XLNZ[njuncs + 1] - 1);
    }

    CHECK(EN_closeH(ph));
    CHECK(EN_close(ph));
    CHECK(EN_deleteproject(ph));
    return 0;
}
