#include <limits.h>
#include <libproc.h>
#include <mach/machine.h>
#include <stdio.h>
#include <stdlib.h>
#include <sys/proc_info.h>

int main(int argc, char **argv) {
    if (argc != 2) return 2;
    char *end;
    long pid = strtol(argv[1], &end, 10);
    if (*end || pid <= 0 || pid > INT_MAX) return 2;

    struct proc_archinfo info;
    if (proc_pidinfo((int)pid, PROC_PIDARCHINFO, 0, &info, sizeof(info)) != sizeof(info)) {
        perror("PROC_PIDARCHINFO");
        return 1;
    }
    switch (info.p_cputype) {
        case CPU_TYPE_ARM64: puts("arm64"); return 0;
        case CPU_TYPE_X86_64: puts("x86_64"); return 0;
        default: return 1;
    }
}
