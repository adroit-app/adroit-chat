#!/usr/bin/env perl
# Fail when the `adroit-chat` crate `cargo publish` would package is missing
# its README, then build the crate from its package alone, as `cargo publish`
# verifies it on release.
#
# Usage: check-crate-package.pl
use strict;
use warnings;

my $crate = 'adroit-chat';

my @files = split /\n/, qx(cargo package --list -p $crate --allow-dirty);
die "cargo package --list failed\n" if $? != 0;
my %packed = map { $_ => 1 } @files;

unless ( $packed{"README.md"} ) {
    print STDERR "README.md is not packaged: crates.io would show no README\n";
    exit 1;
}
printf "%s package: %d files\n", $crate, scalar @files;

system( 'cargo', 'package', '-p', $crate, '--allow-dirty' ) == 0 or exit 1;
