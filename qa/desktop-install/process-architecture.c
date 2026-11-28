#include <limits.h>
#include <stdio.h>
#include <stdlib.h>
#include <sys/proc.h>
#include <sys/sysctl.h>

#ifndef __arm64__
#error This probe expects an Apple Silicon host
#endif

int main(int argc, char **argv) {
    if (argc != 2) return 2;
    char *end;
    long pid = strtol(argv[1], &end, 10);
    if (*end || pid <= 0 || pid > INT_MAX) return 2;

    int query[] = {CTL_KERN, KERN_PROC, KERN_PROC_PID, (int)pid};
    struct kinfo_proc info;
    size_t size = sizeof(info);
    if (sysctl(query, 4, &info, &size, NULL, 0) != 0) {
        perror("KERN_PROC_PID");
        return 1;
    }
    if (size != sizeof(info) || info.kp_proc.p_pid != pid) {
        fputs("Requested process is unavailable\n", stderr);
        return 1;
    }
    puts((info.kp_proc.p_flag & P_TRANSLATED) ? "x86_64" : "arm64");
    return 0;
}
