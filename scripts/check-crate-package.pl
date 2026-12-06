#!/usr/bin/env perl
# Fail when the `adroit-chat` crate `cargo publish` would package is missing
# the Chat's built page, then build the crate from its package alone, as
# `cargo publish` verifies it on release.
#
# The page is build output git does not track (`just ui`), and the crate
# embeds whatever build.rs finds: a package without it would publish the page
# that says to build it, and nothing else would notice.
#
# Usage: check-crate-package.pl
use strict;
use warnings;

my $crate = 'adroit-chat';

my @files = split /\n/, qx(cargo package --list -p $crate --allow-dirty);
die "cargo package --list failed\n" if $? != 0;
my %packed = map { $_ => 1 } @files;

my @failures;
push @failures, "ui/dist/$_ is not packaged (run `just ui`)"
  for grep { !$packed{"ui/dist/$_"} } qw(index.html preferences.html viewer.html);
push @failures, 'ui/dist/assets/ is empty in the package (run `just ui`)'
  unless grep { m{\Aui/dist/assets/} } @files;
push @failures, map { "$_ is packaged: the page that says to build the page" }
  grep { m{\Aui/missing/} } @files;
push @failures, "README.md is not packaged: crates.io would show no README"
  unless $packed{"README.md"};
if (@failures) {
    print STDERR "$_\n" for @failures;
    exit 1;
}
printf "%s package lists the built page: %d files\n", $crate, scalar @files;

system( 'cargo', 'package', '-p', $crate, '--allow-dirty' ) == 0 or exit 1;
