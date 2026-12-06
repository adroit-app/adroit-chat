#!/usr/bin/env perl
# Fail when the `adroit-chat` crate `cargo publish` would package is missing
# the Chat's built page, then build the crate from its package alone, as
# `cargo publish` verifies it on release.
#
# The page is build output git does not track (`just ui`), and the crate
# embeds whatever build.rs finds: a package without it would publish the page
# that says to build it, and nothing else would notice.
#
# The verification build needs every dependency from crates.io. While
# acp-adapter is taken by path, cargo cannot package the crate at all, so that
# half is skipped, saying so, and only the file list is checked.
#
# Usage: check-crate-package.pl
use strict;
use warnings;
use JSON::PP qw(decode_json);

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
if (@failures) {
    print STDERR "$_\n" for @failures;
    exit 1;
}
printf "%s package lists the built page: %d files\n", $crate, scalar @files;

my $metadata = decode_json(scalar qx(cargo metadata --format-version 1 --no-deps));
die "cargo metadata failed\n" if $? != 0;
my ($package) = grep { $_->{name} eq $crate } @{ $metadata->{packages} };
# A dev-dependency by path is fine: cargo drops it from the package.
my @by_path = grep { defined $_->{path} && $_->{req} eq '*' && ( $_->{kind} // '' ) ne 'dev' }
  @{ $package->{dependencies} };
if (@by_path) {
    printf STDERR
      "skipping the verification build: %s taken by path with no version, which cargo cannot package\n",
      join ', ', map { $_->{name} } @by_path;
    exit 0;
}

system( 'cargo', 'package', '-p', $crate, '--allow-dirty' ) == 0 or exit 1;
